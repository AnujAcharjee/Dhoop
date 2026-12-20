from datetime import timedelta
from math import cos, radians, sin

from astral import Observer
from astral.sun import azimuth, elevation

from backend.models import DirectSunWindow, ExposureProfile, SiteHour, SolarInterval, WeatherHour


def sky_visibility(profile: ExposureProfile, bearing: float, altitude: float) -> bool | None:
    if altitude <= 0:
        return False
    sectors = [sector for sector in profile.sectors if sector.contains_heading(bearing)]
    if any(sector.min_elevation <= altitude <= sector.max_elevation for sector in sectors):
        return True
    return False if profile.complete else None


def estimate_hour(profile: ExposureProfile, weather: WeatherHour) -> SiteHour:
    start = weather.end - timedelta(hours=1)
    observer = Observer(profile.latitude, profile.longitude)
    visible, unknown, projected = 0, 0, 0.0
    intervals = []
    for index in range(12):
        sample_start = start + timedelta(minutes=5 * index)
        sample_end = sample_start + timedelta(minutes=5)
        moment = sample_start + timedelta(minutes=2.5)
        bearing, altitude = azimuth(observer, moment), elevation(observer, moment)
        visibility = sky_visibility(profile, bearing, altitude)
        if visibility is not False:
            confirmed = visibility is True
            if intervals and intervals[-1].end == sample_start and intervals[-1].confirmed == confirmed:
                intervals[-1].end = sample_end
            else:
                intervals.append(SolarInterval(start=sample_start, end=sample_end, confirmed=confirmed,
                                               azimuth=round(bearing, 1), elevation=round(altitude, 1)))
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
        geometry=geometry, weather=weather, solar_intervals=intervals)


def calculate_forecast(profile: ExposureProfile, hours: list[WeatherHour]) -> list[SiteHour]:
    return [estimate_hour(profile, hour) for hour in hours]


def direct_sun_windows(hours: list[SiteHour]) -> list[DirectSunWindow]:
    """Merge adjacent five-minute solar alignments while retaining hourly weather uncertainty."""
    windows = []
    for hour in hours:
        sunshine = hour.weather.sunshine_seconds
        for interval in hour.solar_intervals:
            seconds = (interval.end - interval.start).total_seconds()
            expected = seconds * sunshine / 3600 * (1 if interval.confirmed else 0.5)
            lower = max(0, seconds + sunshine - 3600) if interval.confirmed else 0
            upper = min(seconds, sunshine)
            weather_sun = sunshine > 0
            if (windows and windows[-1].end == interval.start
                    and windows[-1].start.date() == interval.start.date()
                    and windows[-1].confirmed == interval.confirmed
                    and windows[-1].weather_sun == weather_sun):
                window = windows[-1]
                window.end = interval.end
                window.expected_seconds += expected
                window.lower_seconds += lower
                window.upper_seconds += upper
            else:
                windows.append(DirectSunWindow(
                    start=interval.start, end=interval.end, confirmed=interval.confirmed,
                    weather_sun=weather_sun, expected_seconds=expected, lower_seconds=lower,
                    upper_seconds=upper, azimuth=interval.azimuth, elevation=interval.elevation,
                ))
    for window in windows:
        window.expected_seconds = round(window.expected_seconds, 1)
        window.lower_seconds = round(window.lower_seconds, 1)
        window.upper_seconds = round(window.upper_seconds, 1)
    return windows
