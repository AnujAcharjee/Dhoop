import asyncio
import hashlib
import logging
import os
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timedelta
from typing import Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from mangum import Mangum
from pydantic import BaseModel, Field, TypeAdapter
from dotenv import load_dotenv

from backend.activities import ActivityRequirements, default_requirements
from backend.agent import reason_with_strands
from backend.auth import current_user, verified_email
from backend.budget import reserve_ai_call
from backend.exposure import analyze_photo, analyze_views
from backend.models import ExposureProfile, PhotoGeometry
from backend.service import DhoopService
from backend.store import Conflict, create_store, utc_now
from backend.weather import ForecastProvider, WeatherUnavailable


load_dotenv()
store = create_store()
service = DhoopService(store, ForecastProvider(sample=os.getenv("DHOOP_WEATHER", "live") == "sample", store=store))


async def monitor():
    while True:
        try:
            await asyncio.to_thread(service.run_due)
        except Exception:
            logging.exception("Background monitoring failed")
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(monitor()) if os.getenv("DHOOP_MODE", "local") == "local" else None
    yield
    if task:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Dhoop", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("DHOOP_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","), allow_methods=["*"], allow_headers=["*"])
handler = Mangum(app, lifespan="off")


@app.exception_handler(KeyError)
async def missing(request, exc):
    return JSONResponse(status_code=404, content={"detail": str(exc)})


@app.exception_handler(Conflict)
async def conflict(request, exc):
    return JSONResponse(status_code=409, content={"detail": str(exc)})


@app.exception_handler(WeatherUnavailable)
async def provider_error(request, exc):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.get("/health")
def health():
    return {"status": "ok", "weather": "sample" if service.provider.sample else "live"}


@app.get("/spaces")
def spaces(user=Depends(current_user)):
    return store.list(user, "space")


@app.post("/spaces", status_code=201)
def create_space(profile: ExposureProfile, user=Depends(current_user)):
    return store.put(user, "space", {"id": str(uuid4()), "profile": profile.model_dump(mode="json")})


@app.get("/spaces/{key}")
def get_space(key: str, user=Depends(current_user)):
    return service.space(user, key)


@app.put("/spaces/{key}")
def update_space(key: str, profile: ExposureProfile, user=Depends(current_user)):
    old = service.space(user, key)
    updated = store.put(user, "space", {"id": key, "profile": profile.model_dump(mode="json")}, old["version"])
    for task in store.list(user, "task"):
        if task["space_id"] == key and task["next_check"]:
            store.put(user, "task", {**task, "recommendation": None, "status": "MONITORING", "next_check": utc_now().isoformat()}, task["version"])
    return updated


@app.delete("/spaces/{key}", status_code=204)
def delete_space(key: str, cancel_tasks: bool = False, user=Depends(current_user)):
    service.space(user, key)
    active = [task for task in store.list(user, "task", consistent=True) if task["space_id"] == key and task.get("next_check")]
    if active and not cancel_tasks:
        raise HTTPException(409, "Cancel active tasks before deleting this space")
    for task in active:
        service.cancel_space_task(user, task["id"], key)
    if any(task["space_id"] == key and task.get("next_check") for task in store.list(user, "task", consistent=True)):
        raise HTTPException(409, "Tasks changed while deleting the space. Please try again.")
    store.delete(user, "space", key)


@app.get("/spaces/{key}/forecast")
def forecast(key: str, user=Depends(current_user)):
    return service.forecast(user, key)


@app.post("/exposure/analyze")
async def exposure(image: UploadFile = File(), heading: float | None = Form(None, ge=0, lt=360), pitch: float | None = Form(None, ge=-80, le=80), fov: float | None = Form(None, ge=20, le=120), consent: bool = Form(False), user=Depends(current_user)):
    if not consent:
        raise HTTPException(400, "Consent to image analysis is required")
    if os.getenv("GEMINI_API_KEY") and not reserve_ai_call(store, 5000, 800):
        raise HTTPException(429, "Today's image analysis budget is exhausted. Please try again tomorrow.")
    try:
        data = await image.read(750_001)
        if not data or len(data) > 750_000:
            raise ValueError("Please use a resized photo smaller than 750 KB")
        if os.getenv("DHOOP_PHOTO_QUEUE_URL"):
            if not os.getenv("GEMINI_API_KEY"):
                raise HTTPException(503, "Photo analysis is unavailable until a Gemini API key is configured.")
            from backend.photo_jobs import enqueue_single_photo

            job = await asyncio.to_thread(enqueue_single_photo, store, user, data, heading, pitch, fov)
            return JSONResponse(status_code=202, content=job)
        return await asyncio.to_thread(analyze_photo, data, heading, pitch, fov)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc


@app.post("/exposure/analyze-views")
async def exposure_views(images: list[UploadFile] = File(), geometry: str = Form(), consent: bool = Form(False), user=Depends(current_user)):
    if not consent:
        raise HTTPException(400, "Consent to image analysis is required")
    try:
        geometries = TypeAdapter(list[PhotoGeometry]).validate_json(geometry)
        if len(images) != 4 or len(geometries) != 4:
            raise ValueError("Capture four views, one in each compass direction")
        data = [await image.read(750_001) for image in images]
        if any(len(image) > 750_000 or not image for image in data):
            raise ValueError("Each view must contain an image smaller than 750 KB")
        if os.getenv("GEMINI_API_KEY") and not reserve_ai_call(store, 20000, 2400):
            raise HTTPException(429, "Today's image analysis budget is exhausted. Please try again tomorrow.")
        if os.getenv("DHOOP_PHOTO_QUEUE_URL"):
            if not os.getenv("GEMINI_API_KEY"):
                raise HTTPException(503, "Photo analysis is unavailable until a Gemini API key is configured.")
            from backend.photo_jobs import enqueue_analysis

            job = await asyncio.to_thread(enqueue_analysis, store, user, data, geometries)
            return JSONResponse(status_code=202, content=job)
        return await asyncio.to_thread(analyze_views, data, geometries)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc


@app.get("/exposure/jobs/{key}")
def exposure_job(key: str, user=Depends(current_user)):
    from backend.photo_jobs import public_job

    job = store.get(user, "photo_job", key)
    if not job or job["expires_at"] <= int(utc_now().timestamp()):
        raise HTTPException(404, "Analysis job not found or expired")
    return public_job(job)


class TaskCreate(BaseModel):
    space_id: str
    message: str = Field(min_length=1, max_length=500)
    requirements: ActivityRequirements | None = None


@app.get("/tasks")
def list_tasks(user=Depends(current_user)):
    return store.list(user, "task")


@app.post("/tasks", status_code=201)
def create_task(data: TaskCreate, user=Depends(current_user)):
    space = service.space(user, data.space_id)
    now = service.now(user)
    requirements, engine = (data.requirements, "manual") if data.requirements else reason_with_strands(data.message, now.astimezone(ZoneInfo(space["profile"]["timezone"])), store)
    if requirements.deadline and requirements.deadline.tzinfo is None:
        requirements.deadline = requirements.deadline.replace(tzinfo=ZoneInfo(space["profile"]["timezone"]))
    if requirements.not_before and requirements.not_before.tzinfo is None:
        requirements.not_before = requirements.not_before.replace(tzinfo=ZoneInfo(space["profile"]["timezone"]))
    task = store.put(user, "task", {"id": str(uuid4()), "space_id": data.space_id, "message": data.message,
        "requirements": requirements.model_dump(mode="json"), "status": "CREATED", "engine": engine,
        "next_check": now.isoformat(), "recommendation": None, "created_at": now.isoformat()})
    try:
        return service.enqueue(user, task["id"]) or task
    except WeatherUnavailable:
        return task


@app.get("/tasks/{key}")
def get_task(key: str, user=Depends(current_user)):
    task = store.get(user, "task", key)
    if not task:
        raise KeyError("Task not found")
    return task


@app.put("/spaces/{key}/sun-reminder")
def enable_sun_reminder(key: str, user=Depends(current_user)):
    service.space(user, key)
    task_id = f"sun-reminder-{key}"
    previous = store.get(user, "task", task_id)
    if previous and previous.get("next_check"):
        return previous
    now = service.now(user)
    try:
        task = store.put(user, "task", {"id": task_id, "space_id": key, "message": "Notify me before direct sunlight arrives",
            "requirements": default_requirements("direct_sun").model_dump(mode="json"), "status": "CREATED",
            "engine": "deterministic", "next_check": now.isoformat(), "recommendation": None,
            "created_at": now.isoformat()}, (previous or {}).get("version"))
    except Conflict:
        return store.get(user, "task", task_id)
    try:
        return service.enqueue(user, task_id) or task
    except WeatherUnavailable:
        return task


class TaskUpdate(BaseModel):
    status: Literal["IN_PROGRESS", "COMPLETED", "CANCELLED", "POSTPONED", "MONITORING"] | None = None
    requirements: ActivityRequirements | None = None


@app.patch("/tasks/{key}")
def update_task(key: str, data: TaskUpdate, user=Depends(current_user)):
    task = get_task(key, user)
    status = data.status or "MONITORING"
    if data.requirements:
        zone = ZoneInfo(service.space(user, task["space_id"])["profile"]["timezone"])
        for field in ("deadline", "not_before"):
            value = getattr(data.requirements, field)
            if value and value.tzinfo is None:
                setattr(data.requirements, field, value.replace(tzinfo=zone))
        task.update(requirements=data.requirements.model_dump(mode="json"), recommendation=None)
    requirements = ActivityRequirements.model_validate(task["requirements"])
    if status == "COMPLETED" and requirements.repeat_daily:
        status = "MONITORING"
        task["recommendation"] = None
        due = utc_now() + timedelta(days=1)
    else:
        due = utc_now() + timedelta(days=1) if status == "POSTPONED" else utc_now()
    if status not in {"COMPLETED", "CANCELLED"}:
        service.space(user, task["space_id"])
    return store.put(user, "task", {**task, "status": status, "next_check": None if status in {"COMPLETED", "CANCELLED"} else due.isoformat()}, task["version"])


@app.post("/tasks/{key}/evaluate")
def evaluate(key: str, user=Depends(current_user)):
    task = get_task(key, user)
    return service.enqueue(user, key) or task


@app.get("/tasks/{key}/history")
def history(key: str, user=Depends(current_user)):
    get_task(key, user)
    return store.list(user, f"history:{key}")


@app.get("/notifications")
def notifications(user=Depends(current_user)):
    return store.list(user, "notification")


class Preferences(BaseModel):
    language: Literal["en", "hi"] = "en"
    email_enabled: bool = False


@app.get("/preferences")
def get_preferences(user=Depends(current_user)):
    return store.get(user, "preferences", "main") or Preferences().model_dump()


@app.put("/preferences")
def preferences(data: Preferences, user=Depends(current_user), authorization: str | None = Header(None)):
    old = store.get(user, "preferences", "main")
    payload = {**(old or {}), **data.model_dump(), "id": "main"}
    if data.email_enabled and not (old or {}).get("email_enabled"):
        if not os.getenv("DHOOP_EMAIL_TOPIC_PREFIX") or not authorization:
            raise HTTPException(400, "Email delivery is available after signing in to the deployed application")
        import boto3
        email = verified_email(authorization)
        sns = boto3.client("sns")
        topic_name = os.environ["DHOOP_EMAIL_TOPIC_PREFIX"] + hashlib.sha256(user.encode()).hexdigest()[:32]
        topic = sns.create_topic(Name=topic_name)["TopicArn"]
        if not payload.get("topic_arn"):
            sns.subscribe(TopicArn=topic, Protocol="email", Endpoint=email, ReturnSubscriptionArn=True)
        payload["topic_arn"] = topic
    return store.put(user, "preferences", payload, old["version"] if old else None)


@app.post("/demo/advance")
def demo_advance(user=Depends(current_user)):
    if not service.provider.sample or os.getenv("DHOOP_MODE", "local") != "local":
        raise HTTPException(404, "Simulation is unavailable")
    tasks = store.list(user, "task")
    previous = store.get(user, "demo_clock", "main")
    simulated = service.now(user) + timedelta(days=1)
    store.put(user, "demo_clock", {"id": "main", "now": simulated.isoformat()}, (previous or {}).get("version"))
    return [service.evaluate(user, task["id"], simulated) for task in tasks if task["next_check"]]
