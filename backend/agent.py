import os
import re
from datetime import datetime, timedelta

from backend.activities import ActivityRequirements, default_requirements


def interpret_request(message: str, now: datetime) -> ActivityRequirements:
    text = message.lower()
    activity = "general"
    for kind, terms in {
        "laundry": ("wash", "laundry", "blanket", "clothes"), "sitting": ("sit", "grandmother", "sunbathe"),
        "gardening": ("plant", "garden"), "exercise": ("exercise", "walk", "run"),
        "food_drying": ("dry food", "papad"), "picnic": ("picnic",),
    }.items():
        if any(term in text for term in terms):
            activity = kind
            break
    defaults = default_requirements(activity)
    duration = re.search(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)", text)
    if duration:
        hours = min(12, float(duration.group(1)))
        defaults.minimum_sun_hours = hours
        defaults.duration_hours = max(defaults.duration_hours, hours)
    if "tomorrow" in text:
        defaults.deadline = (now + timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
    elif "today" in text:
        defaults.deadline = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    if "afternoon" in text:
        defaults.earliest_hour = 12
    return defaults


def reason_with_strands(message: str, now: datetime) -> tuple[ActivityRequirements, str]:
    fallback = interpret_request(message, now)
    if not os.getenv("GEMINI_API_KEY"):
        return fallback, "deterministic"
    try:
        from strands import Agent, tool
        from strands.models.gemini import GeminiModel

        @tool
        def get_activity_defaults(activity: str) -> dict:
            """Retrieve default environmental requirements for a supported household activity."""
            return default_requirements(activity).model_dump(mode="json")

        model = GeminiModel(client_args={"api_key": os.environ["GEMINI_API_KEY"]}, model_id=os.getenv("GEMINI_MODEL", "gemini-2.5-flash-lite"), params={"max_output_tokens": 700})
        agent = Agent(model=model, tools=[get_activity_defaults], system_prompt="Interpret a household sunlight request. Extract validated requirements using the specified schema. Use local time and avoid inventing measurements or health advice.", callback_handler=None)
        result = agent.structured_output(ActivityRequirements, f"Current local time: {now.isoformat()}\nUser task: {message}")
        return ActivityRequirements.model_validate(result), "strands-gemini"
    except Exception:
        return fallback, "deterministic-fallback"
