import os
import re
from datetime import datetime, timedelta

from backend.activities import ActivityRequirements, default_requirements
from backend.budget import reserve_ai_call


def create_agent(tools, prompt, store):
    from strands import Agent
    from strands.hooks import BeforeModelCallEvent
    from strands.models.gemini import GeminiModel

    calls = 0

    def limit(event: BeforeModelCallEvent):
        nonlocal calls
        calls += 1
        if calls > 3 or not reserve_ai_call(store, event.projected_input_tokens or 4000, 800):
            event.cancel = "Daily or per-task AI budget reached"

    model = GeminiModel(client_args={"api_key": os.environ["GEMINI_API_KEY"]}, model_id=os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite"), params={"max_output_tokens": 800})
    agent = Agent(model=model, tools=tools, system_prompt=prompt, callback_handler=None)
    agent.hooks.add_callback(BeforeModelCallEvent, limit)
    return agent


def interpret_request(message: str, now: datetime) -> ActivityRequirements:
    text = message.lower()
    activity = "general"
    for kind, terms in {
        "laundry": ("wash", "laundry", "blanket", "clothes", "कंबल", "कपड़े"), "sitting": ("sit", "grandmother", "sunbathe", "बैठ"),
        "gardening": ("plant", "garden", "पौधे"), "exercise": ("exercise", "walk", "run", "व्यायाम"),
        "food_drying": ("dry food", "papad", "पापड़"), "picnic": ("picnic", "पिकनिक"),
    }.items():
        if any(term in text for term in terms):
            activity = kind
            break
    if activity == "general" and ("sun" in text or "धूप" in text) and any(term in text for term in ("notify", "remind", "alert", "direct sun", "sunlight timing", "sunlight window", "सूचित")):
        activity = "direct_sun"
    defaults = default_requirements(activity)
    number_words = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पाँच": 5}
    duration = re.search(r"(\d+(?:\.\d+)?|" + "|".join(number_words) + r")\s*(?:hours?|hrs?|घंटे|घंटा)", text)
    if duration:
        raw = duration.group(1)
        hours = min(12, number_words[raw] if raw in number_words else float(raw))
        defaults.minimum_sun_hours = hours
        defaults.duration_hours = max(defaults.duration_hours, hours)
    if "tomorrow" in text or "कल" in text:
        defaults.not_before = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        defaults.deadline = (now + timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
    elif "today" in text or "आज" in text:
        defaults.deadline = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    if "afternoon" in text:
        defaults.earliest_hour = 12
    if "morning" in text or "सुबह" in text:
        defaults.latest_hour = 12
    if "strong" in text:
        defaults.minimum_intensity = 250
    if "this week" in text:
        defaults.deadline = now + timedelta(days=7)
    if "daily" in text or "every day" in text or "रोज़" in text:
        defaults.repeat_daily = True
    return defaults


def reason_with_strands(message: str, now: datetime, store=None) -> tuple[ActivityRequirements, str]:
    fallback = interpret_request(message, now)
    if fallback.activity == "direct_sun":
        return fallback, "deterministic"
    if not os.getenv("GEMINI_API_KEY"):
        return fallback, "deterministic"
    try:
        from strands import tool

        @tool
        def get_activity_defaults(activity: str) -> dict:
            """Retrieve default environmental requirements for a supported household activity."""
            return default_requirements(activity).model_dump(mode="json")

        agent = create_agent([get_activity_defaults], "Interpret a household sunlight request. Extract validated requirements using the specified schema. Use local time and avoid inventing measurements or health advice.", store)
        result = agent.structured_output(ActivityRequirements, f"Current local time: {now.isoformat()}\nUser task: {message}")
        return ActivityRequirements.model_validate(result), "strands-gemini"
    except Exception:
        return fallback, "deterministic-fallback"


def explain_plan(task, profile, windows, store):
    """Ground a short planning explanation in computed, owned task data."""
    if not os.getenv("GEMINI_API_KEY"):
        return None
    try:
        from pydantic import BaseModel, Field
        from strands import tool

        class Explanation(BaseModel):
            summary: str = Field(max_length=300)

        @tool
        def get_exposure_profile() -> dict:
            """Return the confirmed exposure geometry for this activity space."""
            return {"kind": profile["kind"], "sectors": profile["sectors"], "complete": profile["complete"]}

        @tool
        def compare_days() -> list:
            """Return ranked, deterministic activity windows with suitability and uncertainty."""
            return [window.model_dump(mode="json") for window in windows[:5]]

        agent = create_agent([get_exposure_profile, compare_days], "Explain the deterministic activity recommendation in one short sentence. Use the tools to understand the exposure and candidate windows. Do not modify the recommendation, fabricate conditions, or promise weather outcomes.", store)
        result = agent.structured_output(Explanation, f"Activity: {task['message']}. Requirements: {task['requirements']}. Status: {task['status']}. Decision: {task['reason']}. Selected window: {task['recommendation']}")
        return result.summary
    except Exception:
        return None
