import json
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from backend.activities import ActivityRequirements, evaluate_windows
from backend.models import ExposureProfile
from backend.store import Conflict, utc_now
from backend.sunlight import calculate_forecast
from backend.weather import ForecastProvider


class DhoopService:
    def __init__(self, store, provider: ForecastProvider):
        self.store = store
        self.provider = provider

    def space(self, owner, key):
        record = self.store.get(owner, "space", key)
        if not record:
            raise KeyError("Space not found")
        return record

    def forecast(self, owner, key, now=None):
        space = self.space(owner, key)
        profile = ExposureProfile.model_validate(space["profile"])
        weather, retrieved, source = self.provider.get(profile, now)
        hours = calculate_forecast(profile, weather)
        days = {}
        for hour in hours:
            date = hour.start.date().isoformat()
            day = days.setdefault(date, {"date": date, "sunshine_hours": 0.0, "lower_hours": 0.0, "upper_hours": 0.0, "max_score": 0})
            day["sunshine_hours"] += hour.direct_seconds / 3600
            day["lower_hours"] += hour.lower_seconds / 3600
            day["upper_hours"] += hour.upper_seconds / 3600
            day["max_score"] = max(day["max_score"], hour.score)
        for day in days.values():
            for name in ("sunshine_hours", "lower_hours", "upper_hours"):
                day[name] = round(day[name], 2)
        return {"space": space, "source": source, "retrieved_at": retrieved.isoformat(), "hours": hours, "days": list(days.values())}

    def evaluate(self, owner, task_id, now=None):
        now = now or utc_now()
        task = self.store.get(owner, "task", task_id)
        if not task:
            raise KeyError("Task not found")
        if task["status"] in {"COMPLETED", "CANCELLED", "EXPIRED"}:
            return task
        requirements = ActivityRequirements.model_validate(task["requirements"])
        data = self.forecast(owner, task["space_id"], now)
        zone = ZoneInfo(data["space"]["profile"]["timezone"])
        local = now.astimezone(zone)
        tomorrow = (local + timedelta(days=1)).replace(hour=6, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        windows = evaluate_windows(data["hours"], requirements, now)
        best = next((window for window in windows if window.meets_requirements), None)
        previous = task.get("recommendation")
        if requirements.deadline and now >= requirements.deadline:
            status, next_check, reason = "EXPIRED", None, "Activity deadline elapsed"
        elif best:
            status = "RECOMMENDED"
            next_check = min(tomorrow, max(now + timedelta(minutes=15), best.start.astimezone(timezone.utc) - timedelta(hours=1)))
            reason = best.reason
        else:
            status, next_check = "MONITORING", tomorrow
            reason = windows[0].reason if windows else "No suitable window within the forecast and requested timing"
        if next_check and requirements.deadline:
            next_check = min(next_check, requirements.deadline.astimezone(timezone.utc))
        recommendation = best.model_dump(mode="json") if best else None
        new = {**task, "status": status, "recommendation": recommendation, "reason": reason,
               "next_check": next_check.isoformat() if next_check else None, "evaluated_at": now.isoformat(), "source": data["source"]}
        saved = self.store.put(owner, "task", new, expected=task["version"])
        self.store.put(owner, f"history:{task_id}", {"id": now.isoformat() + "-" + str(saved["version"]), "status": status, "reason": reason,
            "at": now.isoformat(), "recommendation": recommendation, "source": data["source"],
            "steps": ["Retrieved latest forecast", "Evaluated the selected space's sunlight", "Compared activity windows", reason]})
        changed = (previous or {}).get("start") != (recommendation or {}).get("start")
        if changed and (recommendation or previous):
            self.notify(owner, saved, now)
        return saved

    def notify(self, owner, task, now):
        key = f"{task['id']}:{task['version']}"
        message = f"Dhoop: {task['message']} — {task['reason']}"
        try:
            self.store.put(owner, "notification", {"id": key, "message": message, "at": now.isoformat(), "task_id": task["id"]})
        except Conflict:
            return
        preferences = self.store.get(owner, "preferences", "main") or {}
        if preferences.get("email_enabled") and preferences.get("topic_arn"):
            import boto3
            boto3.client("sns").publish(TopicArn=preferences["topic_arn"], Message=message, Subject="Dhoop sunlight update")

    def enqueue(self, owner, task_id):
        queue = os.getenv("DHOOP_QUEUE_URL")
        if queue:
            import boto3
            boto3.client("sqs").send_message(QueueUrl=queue, MessageBody=json.dumps({"owner": owner, "task_id": task_id}))
            return None
        return self.evaluate(owner, task_id)

    def run_due(self, now=None):
        now = now or utc_now()
        for owner, task in self.store.due(now):
            try:
                self.enqueue(owner, task["id"]) if os.getenv("DHOOP_QUEUE_URL") else self.evaluate(owner, task["id"], now)
            except Conflict:
                continue
