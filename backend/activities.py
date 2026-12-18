from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from backend.models import SiteHour


class ActivityRequirements(BaseModel):
    activity: Literal["laundry", "sitting", "gardening", "exercise", "food_drying", "picnic", "general"] = "general"
    duration_hours: float = Field(default=2, gt=0, le=12)
    minimum_sun_hours: float = Field(default=1, ge=0, le=12)
    earliest_hour: int = Field(default=6, ge=0, le=23)
    latest_hour: int = Field(default=20, ge=1, le=24)
    deadline: datetime | None = None
    not_before: datetime | None = None
    minimum_intensity: float = Field(default=0, ge=0, le=1200)
    repeat_daily: bool = False
    max_rain_probability: float = Field(default=30, ge=0, le=100)

    @model_validator(mode="after")
    def validate_window(self):
        if self.earliest_hour >= self.latest_hour:
            raise ValueError("Earliest hour must precede latest hour")
        if self.minimum_sun_hours > self.duration_hours:
            raise ValueError("Minimum sunlight duration cannot exceed activity duration")
        if self.not_before and self.deadline and self.not_before.tzinfo and self.deadline.tzinfo and self.not_before >= self.deadline:
            raise ValueError("Deadline must follow the earliest activity date")
        return self


DEFAULTS = {
    "laundry": (3, 2, 80, 35),
    "sitting": (1, 0.5, 100, 25),
    "gardening": (2, 1, 100, 30),
    "exercise": (1, 0, 100, 25),
    "food_drying": (4, 3, 65, 25),
    "picnic": (2, 1, 100, 25),
    "general": (2, 1, 100, 35),
}


class ActivityWindow(BaseModel):
    start: datetime
    end: datetime
    sunshine_hours: float
    lower_hours: float
    upper_hours: float
    score: int
    reason: str
    meets_requirements: bool


def default_requirements(activity: str) -> ActivityRequirements:
    duration, sun, _, _ = DEFAULTS[activity]
    return ActivityRequirements(activity=activity, duration_hours=duration, minimum_sun_hours=sun)


def evaluate_windows(forecast: list[SiteHour], requirements: ActivityRequirements, now: datetime) -> list[ActivityWindow]:
    _, _, max_humidity, max_wind = DEFAULTS[requirements.activity]
    windows = []
    for index, first in enumerate(forecast):
        if first.start < now or first.start.hour < requirements.earliest_hour or (requirements.not_before and first.start < requirements.not_before):
            continue
        interval = []
        for hour in forecast[index:]:
            if interval and hour.start != interval[-1].end:
                break
            if hour.start.date() != first.start.date() or hour.start.hour >= requirements.latest_hour:
                break
            if requirements.deadline and hour.end > requirements.deadline:
                break
            interval.append(hour)
            if (hour.end - first.start).total_seconds() >= requirements.duration_hours * 3600:
                break
        if not interval or (interval[-1].end - first.start).total_seconds() < requirements.duration_hours * 3600:
            continue
        # Forecasts are hourly; do not fabricate precise sub-hour weather windows.
        sun = sum(hour.direct_seconds for hour in interval) / 3600
        lower = sum(hour.lower_seconds for hour in interval) / 3600
        upper = sum(hour.upper_seconds for hour in interval) / 3600
        reasons = []
        if sun < requirements.minimum_sun_hours:
            reasons.append("insufficient expected direct sunlight")
        if requirements.minimum_intensity and max(hour.direct_wm2 for hour in interval) < requirements.minimum_intensity:
            reasons.append("insufficient sunlight intensity")
        if max(hour.weather.precipitation_probability for hour in interval) > requirements.max_rain_probability:
            reasons.append("rain risk exceeds preference")
        if max(hour.weather.humidity for hour in interval) > max_humidity:
            reasons.append("high humidity")
        if max(hour.weather.wind for hour in interval) > max_wind:
            reasons.append("strong wind")
        if requirements.activity in {"sitting", "exercise", "picnic"}:
            if any(hour.weather.apparent_temperature < 10 or hour.weather.apparent_temperature > 34 for hour in interval):
                reasons.append("temperature outside comfortable range")
            if any(hour.weather.aqi is not None and hour.weather.aqi > 150 for hour in interval):
                reasons.append("poor air quality")
        score = max(0, round(sum(hour.score for hour in interval) / len(interval)) - 15 * len(reasons))
        windows.append(ActivityWindow(start=first.start, end=interval[-1].end, sunshine_hours=round(sun, 2),
            lower_hours=round(lower, 2), upper_hours=round(upper, 2), score=score,
            reason=", ".join(reasons) if reasons else "Expected sunlight and weather meet the selected requirements",
            meets_requirements=not reasons))
    return sorted(windows, key=lambda item: (not item.meets_requirements, -item.score, item.start))
