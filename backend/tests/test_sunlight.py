from datetime import datetime, timezone

from backend.activities import ActivityRequirements, default_requirements, evaluate_windows
from backend.models import ExposureProfile, SkySector
from backend.exposure import SkyColumn, project_sky
from backend.agent import interpret_request
from backend.sunlight import calculate_forecast, direct_sun_windows, sky_visibility
from backend.weather import sample_weather


def profile(**kwargs):
    return ExposureProfile(name="My roof", latitude=22.57, longitude=88.36, **kwargs)


def test_wraparound_and_overhead():
    space = profile(sectors=[SkySector(heading=0, width=90, min_elevation=10, max_elevation=65)], complete=True)
    assert sky_visibility(space, 350, 30) is True
    assert sky_visibility(space, 350, 80) is False
    assert sky_visibility(space, 180, 30) is False
    assert sky_visibility(space, 0, -1) is False


def test_unknown_sectors_have_bounds():
    now = datetime(2026, 12, 19, tzinfo=timezone.utc)
    space = profile()
    results = calculate_forecast(space, sample_weather(space, now)[:24])
    assert any(hour.geometry == "uncertain" for hour in results)
    assert all(0 <= hour.lower_seconds <= hour.direct_seconds <= hour.upper_seconds <= 3600 for hour in results)


def test_same_weather_different_exposure():
    now = datetime(2026, 12, 19, tzinfo=timezone.utc)
    east = profile(sectors=[SkySector(heading=90, width=180)], complete=True)
    west = profile(sectors=[SkySector(heading=270, width=180)], complete=True)
    weather = sample_weather(east, now)[:24]
    left = calculate_forecast(east, weather)
    right = calculate_forecast(west, weather)
    assert sum(hour.direct_seconds for hour in left[:12]) > sum(hour.direct_seconds for hour in right[:12])
    assert sum(hour.direct_seconds for hour in right[12:]) > sum(hour.direct_seconds for hour in left[12:])
    assert all(hour.upper_seconds <= hour.weather.sunshine_seconds for hour in left + right)


def test_windows_respect_deadline():
    now = datetime(2026, 12, 19, 2, tzinfo=timezone.utc)
    space = profile(sectors=[SkySector(heading=0, width=360)], complete=True)
    results = calculate_forecast(space, sample_weather(space, now))
    deadline = datetime(2026, 12, 20, tzinfo=timezone.utc)
    windows = evaluate_windows(results, ActivityRequirements(deadline=deadline), now)
    assert windows
    assert all(window.end <= deadline and window.start >= now for window in windows)


def test_calibrated_photo_sky_sector():
    sectors = project_sky([SkyColumn(x=0.5, top=0, bottom=0.5)], heading=180, pitch=0, fov=70, aspect=1.5)
    assert len(sectors) == 1
    assert sectors[0].heading == 180
    assert sectors[0].min_elevation == 0
    assert sectors[0].max_elevation > 0


def test_tomorrow_request_has_date_bounds():
    now = datetime(2026, 12, 19, 8, tzinfo=timezone.utc)
    requirements = interpret_request("Find two hours of sun tomorrow afternoon", now)
    assert requirements.not_before.date().day == 20
    assert requirements.deadline.date().day == 21
    assert requirements.earliest_hour == 12


def test_west_room_opening_keeps_short_sun_intervals_and_cloudy_alignment():
    now = datetime(2026, 12, 20, tzinfo=timezone.utc)
    room = profile(kind="room", complete=True, sectors=[SkySector(heading=270, width=60, min_elevation=0, max_elevation=2)])
    weather = sample_weather(room, now)[:24]
    hours = calculate_forecast(room, weather)
    windows = direct_sun_windows(hours)
    assert len(windows) == 1
    window = windows[0]
    assert window.confirmed and window.weather_sun
    assert window.start.hour >= 16
    assert 0 < window.expected_seconds < 900
    reminders = evaluate_windows(hours, default_requirements("direct_sun"), now)
    assert reminders and reminders[0].start == window.start

    cloudy = [hour.model_copy(update={"sunshine_seconds": 0, "dni": 0}) for hour in weather]
    cloudy_windows = direct_sun_windows(calculate_forecast(room, cloudy))
    assert cloudy_windows[0].start == window.start and cloudy_windows[0].end == window.end
    assert not cloudy_windows[0].weather_sun and cloudy_windows[0].expected_seconds == 0
    assert not evaluate_windows(calculate_forecast(room, cloudy), default_requirements("direct_sun"), now)

    narrow = room.model_copy(update={"sectors": [SkySector(heading=270, width=30)]})
    assert not direct_sun_windows(calculate_forecast(narrow, weather))


def test_unconfirmed_elevation_outside_photo_estimate_remains_uncertain():
    space = profile(sectors=[SkySector(heading=270, width=30, min_elevation=10, max_elevation=30)], complete=False)
    assert sky_visibility(space, 270, 20) is True
    assert sky_visibility(space, 270, 40) is None


def test_direct_sun_reminder_notifies_once_before_short_window(tmp_path):
    from datetime import timedelta
    from backend.service import DhoopService
    from backend.store import SQLiteStore
    from backend.weather import ForecastProvider

    store = SQLiteStore(str(tmp_path / "sun-reminder.sqlite3"))
    service = DhoopService(store, ForecastProvider(sample=True))
    room = profile(kind="room", complete=True, sectors=[SkySector(heading=270, width=60, max_elevation=2)])
    store.put("user", "space", {"id": "room", "profile": room.model_dump(mode="json")})
    requirements = default_requirements("direct_sun")
    now = datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc)
    store.put("user", "task", {"id": "reminder", "space_id": "room", "message": "Notify me before direct sun",
        "requirements": requirements.model_dump(mode="json"), "status": "CREATED", "engine": "manual",
        "next_check": now.isoformat(), "recommendation": None})
    task = service.evaluate("user", "reminder", now)
    assert task["recommendation"]
    assert not store.list("user", "notification")
    start = datetime.fromisoformat(task["recommendation"]["start"])
    near = start - timedelta(minutes=20)
    service.evaluate("user", "reminder", near)
    service.evaluate("user", "reminder", near + timedelta(minutes=5))
    notices = store.list("user", "notification")
    assert len(notices) == 1
    assert "Direct sun is expected" in notices[0]["message"]
