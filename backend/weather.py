from datetime import datetime, timedelta, timezone
import hashlib
from math import sin, pi
from zoneinfo import ZoneInfo

import httpx

from backend.models import ExposureProfile, WeatherHour
from backend.store import Conflict


FIELDS = {
    "sunshine_seconds": "sunshine_duration",
    "dni": "direct_normal_irradiance",
    "dhi": "diffuse_radiation",
    "temperature": "temperature_2m",
    "apparent_temperature": "apparent_temperature",
    "humidity": "relative_humidity_2m",
    "wind": "wind_speed_10m",
    "precipitation_probability": "precipitation_probability",
    "cloud_cover": "cloud_cover",
    "low_cloud_cover": "cloud_cover_low",
    "visibility": "visibility",
    "weather_code": "weather_code",
    "direct_radiation": "direct_radiation",
    "shortwave_radiation": "shortwave_radiation",
}


class WeatherUnavailable(RuntimeError):
    pass


class ForecastProvider:
    def __init__(self, sample: bool = False, store=None):
        self.sample = sample
        self.cache: dict = {}
        self.store = store

    def get(self, profile: ExposureProfile, now: datetime | None = None):
        now = now or datetime.now(timezone.utc)
        key = (round(profile.latitude, 2), round(profile.longitude, 2), profile.timezone)
        if self.sample:
            return sample_weather(profile, now), now, "sample"
        cached = self.cache.get(key)
        if cached and now - cached[1] < timedelta(minutes=30):
            return cached
        cache_id = hashlib.sha256(repr(key).encode()).hexdigest()
        persisted = self.store.get("__weather__", "forecast", cache_id) if self.store else None
        if persisted and now - datetime.fromisoformat(persisted["retrieved_at"]) < timedelta(minutes=30):
            result = ([WeatherHour.model_validate(value) for value in persisted["hours"]], datetime.fromisoformat(persisted["retrieved_at"]), "open-meteo")
            self.cache[key] = result
            return result
        try:
            with httpx.Client(timeout=10, transport=httpx.HTTPTransport(retries=1)) as client:
                response = client.get("https://api.open-meteo.com/v1/forecast", params={
                    "latitude": key[0], "longitude": key[1], "timezone": profile.timezone,
                    "hourly": ",".join(FIELDS.values()), "forecast_days": 8,
                })
                response.raise_for_status()
                data = response.json()["hourly"]
                air = {}
                try:
                    response = client.get("https://air-quality-api.open-meteo.com/v1/air-quality", params={
                        "latitude": key[0], "longitude": key[1], "timezone": profile.timezone,
                        "hourly": "us_aqi", "forecast_days": 5,
                    })
                    response.raise_for_status()
                    result = response.json()["hourly"]
                    air = dict(zip(result["time"], result["us_aqi"]))
                except (httpx.HTTPError, ValueError, KeyError):
                    pass
            zone = ZoneInfo(profile.timezone)
            hours = []
            first_day = datetime.fromisoformat(data["time"][0]).replace(tzinfo=zone)
            for index, stamp in enumerate(data["time"]):
                end = datetime.fromisoformat(stamp).replace(tzinfo=zone)
                if not first_day < end <= first_day + timedelta(days=7):
                    continue
                values = {name: data[field][index] for name, field in FIELDS.items()}
                if any(value is None for value in values.values()):
                    continue
                hours.append(WeatherHour(end=end, aqi=air.get(stamp), **values))
            if not hours:
                raise WeatherUnavailable("Forecast contains no usable hours")
        except (httpx.HTTPError, ValueError, KeyError, IndexError) as exc:
            raise WeatherUnavailable("Weather provider is temporarily unavailable") from exc
        result = hours, now, "open-meteo"
        if len(self.cache) >= 256:
            self.cache.pop(next(iter(self.cache)))
        self.cache[key] = result
        if self.store:
            try:
                self.store.put("__weather__", "forecast", {"id":cache_id,"retrieved_at":now.isoformat(),"hours":[hour.model_dump(mode="json") for hour in hours],"expires_at":int((now+timedelta(hours=1)).timestamp())}, (persisted or {}).get("version"))
            except Conflict:
                pass
        return result


def sample_weather(profile: ExposureProfile, now: datetime) -> list[WeatherHour]:
    """Reproducible demonstration weather, never treated as a live forecast."""
    start = now.astimezone(ZoneInfo(profile.timezone)).replace(hour=0, minute=0, second=0, microsecond=0)
    hours = []
    for index in range(1, 7 * 24 + 1):
        end = start + timedelta(hours=index)
        hour = (index - 0.5) % 24
        day = (index - 1) // 24
        strength = max(0.0, sin(pi * (hour - 6) / 12)) if 6 < hour < 18 else 0.0
        clear = (0.65, 0.92, 0.36, 0.97, 0.8, 0.45, 0.88)[(start.date().toordinal() + day) % 7]
        if day == 0 and start.date().toordinal() % 4 == 0:
            clear = 0.36  # A deterministic same-day forecast revision for the demo.
        rain = 65 if clear < 0.4 else 5
        hours.append(WeatherHour(end=end, sunshine_seconds=3600 * clear if strength > 0.1 else 0,
            dni=round(820 * clear * strength, 2), dhi=round(90 * strength, 2),
            temperature=15 + 11 * strength, apparent_temperature=14 + 12 * strength,
            humidity=82 - 40 * clear * strength, wind=7 + 3 * strength,
            precipitation_probability=rain, cloud_cover=100 * (1 - clear), low_cloud_cover=45 * (1 - clear),
            visibility=4000 + 12000 * clear, weather_code=3 if clear < 0.5 else 0,
            direct_radiation=600 * clear * strength, shortwave_radiation=690 * strength, aqi=72))
    return hours
