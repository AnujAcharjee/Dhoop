from datetime import timedelta
from math import cos, radians, sin

from astral import Observer
from astral.sun import azimuth, elevation

from backend.models import ExposureProfile, SiteHour, WeatherHour


def sky_visibility(profile: ExposureProfile, bearing: float, altitude: float) -> bool | None:
    if altitude <= 0:
        return False
    sectors = [sector for sector in profile.sectors if sector.contains_heading(bearing)]
    if sectors:
        return any(sector.min_elevation <= altitude <= sector.max_elevation for sector in sectors)
    return False if profile.complete else None


def estimate_hour(profile: ExposureProfile, weather: WeatherHour) -> SiteHour:
    start = weather.end - timedelta(hours=1)
    observer = Observer(profile.latitude, profile.longitude)
    visible, unknown, projected = 0, 0, 0.0
    for index in range(12):
        moment = start + timedelta(minutes=5 * index + 2.5)
        bearing, altitude = azimuth(observer, moment), elevation(observer, moment)
        visibility = sky_visibility(profile, bearing, altitude)
        if visibility is True:
            visible += 300
            projected += max(0, sin(radians(altitude)))
        elif visibility is None:
            unknown += 300
            projected += 0.5 * max(0, sin(radians(altitude)))
    sunshine = weather.sunshine_seconds
    lower = max(0, visible + sunshine - 3600)
    upper = min(sunshine, visible + unknown)
    expected = (visible + unknown / 2) * sunshine / 3600
    direct = weather.dni * projected / 12
    # An isotropic-sky approximation for confirmed open sectors only; unknown sky stays unknown.
    sky_fraction = None
    if profile.complete:
        rays = [(sky_visibility(profile, float(a), float(e)), sin(radians(e)) * cos(radians(e))) for a in range(0, 360, 10) for e in range(5, 90, 10)]
        sky_fraction = sum(weight for visible, weight in rays if visible is True) / sum(weight for _, weight in rays)
    diffuse = weather.dhi * sky_fraction if sky_fraction is not None else None
    score = round(min(100, 70 * expected / 3600 + 30 * min(direct / 300, 1)))
    intensity = next(label for ceiling, label in ((25, "Very low"), (100, "Low"), (250, "Moderate"), (450, "Strong"), (float("inf"), "Very strong")) if direct < ceiling)
    middle = start + timedelta(minutes=30)
    geometry = "uncertain" if unknown else "open" if visible == 3600 else "partial" if visible else "shaded"
    return SiteHour(start=start, end=weather.end, azimuth=round(azimuth(observer, middle), 1),
        elevation=round(elevation(observer, middle), 1), direct_seconds=round(expected, 1),
        lower_seconds=round(lower, 1), upper_seconds=round(upper, 1), direct_wm2=round(direct, 1),
        diffuse_wm2=round(diffuse, 1) if diffuse is not None else None, score=score, intensity=intensity,
        geometry=geometry, weather=weather)


def calculate_forecast(profile: ExposureProfile, hours: list[WeatherHour]) -> list[SiteHour]:
    return [estimate_hour(profile, hour) for hour in hours]
