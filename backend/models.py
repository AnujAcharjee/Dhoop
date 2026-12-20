from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator


class SkySector(BaseModel):
    heading: float = Field(ge=0, lt=360)
    width: float = Field(gt=0, le=360)
    min_elevation: float = Field(default=0, ge=0, le=90)
    max_elevation: float = Field(default=90, ge=0, le=90)

    @model_validator(mode="after")
    def valid_elevation(self):
        if self.min_elevation >= self.max_elevation:
            raise ValueError("Minimum elevation must be below maximum elevation")
        return self

    def contains_heading(self, azimuth: float) -> bool:
        return abs((azimuth - self.heading + 180) % 360 - 180) <= self.width / 2


class PhotoGeometry(BaseModel):
    heading: float = Field(ge=0, lt=360)
    pitch: float = Field(ge=-80, le=80)
    fov: float = Field(ge=20, le=120)
    sensor_confirmed: bool = False


class ExposureProfile(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    timezone: str = "Asia/Kolkata"
    kind: Literal["balcony", "rooftop", "terrace", "courtyard", "room"] = "balcony"
    sectors: list[SkySector] = Field(default_factory=list, max_length=36)
    complete: bool = False
    source: Literal["manual", "photo-assisted", "observed"] = "manual"
    notes: str = Field(default="", max_length=1000)
    floor_height_m: float | None = Field(default=None, ge=0, le=1000)
    photo_heading: float | None = Field(default=None, ge=0, lt=360)
    photo_pitch: float | None = Field(default=None, ge=-80, le=80)
    photo_fov: float | None = Field(default=None, ge=20, le=120)
    facing_heading: float | None = Field(default=None, ge=0, lt=360)
    photo_views: list[PhotoGeometry] = Field(default_factory=list, max_length=4)

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Unknown timezone") from exc
        return value


class WeatherHour(BaseModel):
    end: datetime
    sunshine_seconds: float = Field(ge=0, le=3600)
    dni: float = Field(ge=0)
    dhi: float = Field(ge=0)
    temperature: float
    apparent_temperature: float
    humidity: float = Field(ge=0, le=100)
    wind: float = Field(ge=0)
    precipitation_probability: float = Field(ge=0, le=100)
    cloud_cover: float = Field(ge=0, le=100)
    low_cloud_cover: float = Field(ge=0, le=100)
    visibility: float = Field(ge=0)
    weather_code: int
    direct_radiation: float = Field(ge=0)
    shortwave_radiation: float = Field(ge=0)
    aqi: float | None = Field(default=None, ge=0)


class SolarInterval(BaseModel):
    start: datetime
    end: datetime
    confirmed: bool
    azimuth: float
    elevation: float


class DirectSunWindow(BaseModel):
    start: datetime
    end: datetime
    confirmed: bool
    weather_sun: bool
    expected_seconds: float
    lower_seconds: float
    upper_seconds: float
    azimuth: float
    elevation: float


class SiteHour(BaseModel):
    start: datetime
    end: datetime
    azimuth: float
    elevation: float
    direct_seconds: float
    lower_seconds: float
    upper_seconds: float
    direct_wm2: float
    diffuse_wm2: float | None
    score: int
    intensity: str
    geometry: Literal["open", "partial", "shaded", "uncertain"]
    weather: WeatherHour
    solar_intervals: list[SolarInterval] = Field(default_factory=list)
