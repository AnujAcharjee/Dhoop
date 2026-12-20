import json
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from astral import Observer
from astral.sun import sun

from backend.activities import ActivityRequirements, evaluate_direct_windows, evaluate_windows
from backend.agent import explain_plan
from backend.models import ExposureProfile
from backend.store import Conflict, utc_now
from backend.sunlight import calculate_forecast, direct_sun_windows, orientation_windows, zero_sun_explanation
from backend.weather import ForecastProvider


class DhoopService:
    def __init__(self, store, provider: ForecastProvider):
        self.store = store
        self.provider = provider
        self.forecast_cache = {}

    def space(self, owner, key):
        record = self.store.get(owner, "space", key)
        if not record:
            raise KeyError("Space not found")
        return record

    def cancel_space_task(self, owner, task_id, space_id):
        for _ in range(3):
            task = self.store.get(owner, "task", task_id)
            if not task or task["space_id"] != space_id or not task.get("next_check"):
                return task
            cancelled = {**task, "status": "CANCELLED", "recommendation": None,
                         "next_check": None, "reason": "Cancelled because the associated space was selected for deletion."}
            cancelled.pop("agent_explanation", None)
            try:
                return self.store.put(owner, "task", cancelled, expected=task["version"])
            except Conflict:
                continue
        raise Conflict("A linked task changed. Please try deleting the space again.")

    def now(self, owner):
        if self.provider.sample:
            clock = self.store.get(owner, "demo_clock", "main")
            if clock:
                return datetime.fromisoformat(clock["now"])
            configured = os.getenv("DHOOP_DEMO_START")
            if configured:
                return datetime.fromisoformat(configured).astimezone(timezone.utc)
        return utc_now()

    def forecast(self, owner, key, now=None):
        now = now or self.now(owner)
        space = self.space(owner, key)
        profile = ExposureProfile.model_validate(space["profile"])
        weather, retrieved, source = self.provider.get(profile, now)
        cache_key = (owner, key, space["version"], retrieved.isoformat(), source)
        cached = self.forecast_cache.get(cache_key)
        if cached:
            return cached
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
            try:
                daylight = sun(Observer(profile.latitude, profile.longitude), date=datetime.fromisoformat(day["date"]).date(), tzinfo=ZoneInfo(profile.timezone))
                day["sunrise"] = daylight["sunrise"].isoformat()
                day["sunset"] = daylight["sunset"].isoformat()
                day["daylight_hours"] = round((daylight["sunset"] - daylight["sunrise"]).total_seconds() / 3600, 2)
            except ValueError:
                day.update(sunrise=None, sunset=None, daylight_hours=None)
        sun_windows = direct_sun_windows(hours)
        ref_windows = orientation_windows(profile, hours)
        explanations = zero_sun_explanation(profile, hours, sun_windows, ref_windows)
        result = {"space": space, "source": source, "retrieved_at": retrieved.isoformat(), "hours": hours, "days": list(days.values()),
                  "sun_windows": sun_windows, "reference_windows": ref_windows, "sun_explanations": explanations}
        if len(self.forecast_cache) >= 64:
            self.forecast_cache.pop(next(iter(self.forecast_cache)))
        self.forecast_cache[cache_key] = result
        return result

    def evaluate(self, owner, task_id, now=None, expected_version=None):
        now = now or self.now(owner)
        task = self.store.get(owner, "task", task_id)
        if not task:
            raise KeyError("Task not found")
        if expected_version is not None and task["version"] != expected_version:
            return task
        if task["status"] in {"COMPLETED", "CANCELLED", "EXPIRED"}:
            return task
        requirements = ActivityRequirements.model_validate(task["requirements"])
        try:
            data = self.forecast(owner, task["space_id"], now)
        except KeyError:
            if self.store.get(owner, "space", task["space_id"]) is not None:
                raise
            return self.cancel_space_task(owner, task_id, task["space_id"])
        if requirements.activity == "direct_sun":
            return self.evaluate_sun_reminder(owner, task, requirements, data, now)
        zone = ZoneInfo(data["space"]["profile"]["timezone"])
        local = now.astimezone(zone)
        tomorrow = (local + timedelta(days=1)).replace(hour=6, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        windows = evaluate_windows(data["hours"], requirements, now)
        best = next((window for window in windows if window.meets_requirements), None)
        previous = task.get("recommendation")
        ongoing = None
        ongoing_risk = False
        if previous and datetime.fromisoformat(previous["start"]) <= now < datetime.fromisoformat(previous["end"]):
            end = datetime.fromisoformat(previous["end"])
            remaining = [hour for hour in data["hours"] if hour.end > now and hour.start < end]
            if remaining and any(hour.weather.precipitation_probability > requirements.max_rain_probability for hour in remaining):
                ongoing = "Rain risk increased during the suggested activity; consider moving items under cover or postponing."
                ongoing_risk = True
                best = None
            elif remaining:
                ongoing = "Current activity window remains suitable for monitoring."
        if requirements.deadline and now >= requirements.deadline:
            status, next_check, reason = "EXPIRED", None, "Activity deadline elapsed"
        elif ongoing_risk:
            status, next_check, reason = "MONITORING", min(tomorrow, now + timedelta(hours=1)), ongoing
        elif ongoing:
            status, next_check, reason = task["status"], min(tomorrow, now + timedelta(minutes=30)), ongoing
        elif best:
            status = "RECOMMENDED"
            next_check = min(tomorrow, max(now + timedelta(minutes=15), best.start.astimezone(timezone.utc) - timedelta(hours=1)))
            reason = best.reason
        else:
            status, next_check = "MONITORING", tomorrow
            reason = windows[0].reason if windows else "No suitable window within the forecast and requested timing"
        if next_check and requirements.deadline:
            next_check = min(next_check, requirements.deadline.astimezone(timezone.utc))
        recommendation = previous if ongoing and not ongoing_risk and status != "EXPIRED" else best.model_dump(mode="json") if best and status != "EXPIRED" else None
        new = {**task, "status": status, "recommendation": recommendation, "reason": reason,
               "next_check": next_check.isoformat() if next_check else None, "evaluated_at": now.isoformat(), "source": data["source"]}
        changed = (previous or {}).get("start") != (recommendation or {}).get("start")
        if (task["status"] == "CREATED" or changed) and task.get("engine") == "strands-gemini":
            explanation = explain_plan(new, data["space"]["profile"], windows, self.store)
            if explanation:
                new["agent_explanation"] = explanation
        elif changed:
            new.pop("agent_explanation", None)
        saved = self.store.put(owner, "task", new, expected=task["version"])
        self.store.put(owner, f"history:{task_id}", {"id": now.isoformat() + "-" + str(saved["version"]), "status": status, "reason": reason,
            "at": now.isoformat(), "recommendation": recommendation, "source": data["source"],
            "steps": ["Retrieved latest forecast", "Evaluated the selected space's sunlight", "Compared activity windows", reason]})
        if changed and (recommendation or previous):
            self.notify(owner, saved, now)
        return saved

    def evaluate_sun_reminder(self, owner, task, requirements, data, now):
        windows = evaluate_direct_windows(data["sun_windows"], requirements, now, data["hours"])
        reference_windows = []
        if not data["space"]["profile"].get("complete"):
            confirmed_dates = {window.start.date() for window in windows}
            ref_candidates = [window for window in data.get("reference_windows", []) if window.start.date() not in confirmed_dates]
            reference_windows = evaluate_direct_windows(ref_candidates, requirements, now, data["hours"], allow_uncertain=True)
            windows = sorted([*windows, *reference_windows], key=lambda window: window.start)
        best = windows[0] if windows else None
        using_reference = best is not None and best in reference_windows
        zone = ZoneInfo(data["space"]["profile"]["timezone"])
        local = now.astimezone(zone)
        tomorrow = (local + timedelta(days=1)).replace(hour=6, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
        previous = task.get("recommendation")
        expired = requirements.deadline and now >= requirements.deadline
        last_alert = task.get("direct_alert_until")
        completed = not requirements.repeat_daily and last_alert and now >= datetime.fromisoformat(last_alert)
        should_notify = False
        if expired or completed:
            status, next_check, best = ("EXPIRED" if expired else "COMPLETED"), None, None
            reason = "Sunlight reminder finished."
        elif best:
            status = "RECOMMENDED"
            should_notify = best.start <= now + timedelta(minutes=30)
            checkpoint = now + timedelta(hours=1) if best.start.date() == local.date() else tomorrow
            next_check = min(checkpoint, best.end, max(now + timedelta(minutes=15), best.start - timedelta(minutes=30)))
            reason = best.reason
        else:
            pending = next((window for window in data["sun_windows"] if window.confirmed and window.start.date() == local.date() and window.end > now), None)
            if not pending and not data["space"]["profile"].get("complete"):
                pending = next((window for window in data.get("reference_windows", []) if window.start.date() == local.date() and window.end > now), None)
            next_check = min(now + timedelta(hours=1), max(now + timedelta(minutes=30), pending.start - timedelta(minutes=30))) if pending else tomorrow
            status = "MONITORING"
            day_exp = (data.get("sun_explanations") or {}).get(local.date().isoformat())
            reason = day_exp["message"] if day_exp else "Waiting for direct sunshine through your opening."
        if next_check and requirements.deadline:
            next_check = min(next_check, requirements.deadline)
        recommendation = best.model_dump(mode="json") if best else None
        new = {**task, "status": status, "recommendation": recommendation, "reason": reason,
               "next_check": next_check.isoformat() if next_check else None, "evaluated_at": now.isoformat(), "source": data["source"]}
        if should_notify and best:
            new["direct_alert_until"] = best.end.isoformat()
        saved = self.store.put(owner, "task", new, expected=task["version"])
        changed = (previous or {}).get("start") != (recommendation or {}).get("start") or task["status"] != status
        if changed:
            self.store.put(owner, f"history:{task['id']}", {"id": now.isoformat() + "-" + str(saved["version"]), "status": status,
                "reason": reason, "at": now.isoformat(), "recommendation": recommendation, "source": data["source"],
                "steps": ["Checked sun position against your opening", "Combined alignment with forecast sunshine", reason]})
        if should_notify and best:
            start, end = best.start.astimezone(zone), best.end.astimezone(zone)
            label = "Possible sunlight" if using_reference else "Direct sun"
            message = (f"{label} is expected at {data['space']['profile']['name']} around "
                       f"{start:%H:%M}–{end:%H:%M}. Make the most of this window while the sky permits.")
            self.notify(owner, saved, now, key=f"{task['id']}:direct-sun:{best.start.isoformat()}", message=message)
        return saved

    def notify(self, owner, task, now, key=None, message=None):
        key = key or f"{task['id']}:{task['version']}"
        message = message or f"Dhoop: {task['message']} — {task['reason']}"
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
            task = self.store.get(owner, "task", task_id)
            if not task:
                raise KeyError("Task not found")
            boto3.client("sqs").send_message(QueueUrl=queue, MessageBody=json.dumps({"owner": owner, "task_id": task_id, "version": task["version"]}))
            return None
        return self.evaluate(owner, task_id)

    def run_due(self, now=None):
        if self.provider.sample and not os.getenv("DHOOP_QUEUE_URL"):
            return
        now = now or utc_now()
        for owner, task in self.store.due(now):
            try:
                self.enqueue(owner, task["id"]) if os.getenv("DHOOP_QUEUE_URL") else self.evaluate(owner, task["id"], now)
            except Conflict:
                continue
