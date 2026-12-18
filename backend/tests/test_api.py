from datetime import datetime, timezone

from fastapi.testclient import TestClient

from backend import main
from backend.service import DhoopService
from backend.store import SQLiteStore
from backend.weather import ForecastProvider
from backend.budget import reserve_ai_call


def test_space_task_and_history(tmp_path, monkeypatch):
    store = SQLiteStore(str(tmp_path / "test.sqlite3"))
    service = DhoopService(store, ForecastProvider(sample=True))
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setattr(main, "service", service)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with TestClient(main.app) as client:
        response = client.post("/spaces", json={"name": "Terrace", "latitude": 22.57, "longitude": 88.36, "kind": "rooftop", "complete": True, "sectors": [{"heading": 0, "width": 360}]})
        assert response.status_code == 201
        key = response.json()["id"]
        forecast = client.get(f"/spaces/{key}/forecast").json()
        assert forecast["source"] == "sample"
        assert len(forecast["days"]) == 7
        task = client.post("/tasks", json={"space_id": key, "message": "Wash my blankets this week"})
        assert task.status_code == 201, task.text
        task = task.json()
        assert task["status"] in {"MONITORING", "RECOMMENDED"}
        assert client.get(f"/tasks/{task['id']}/history").json()
        previous_date = forecast["days"][0]["date"]
        assert client.post("/demo/advance").status_code == 200
        assert client.get(f"/spaces/{key}/forecast").json()["days"][0]["date"] > previous_date
        assert len(client.get(f"/tasks/{task['id']}/history").json()) == 2
        assert not store.get("another-user", "space", key)
        assert client.patch(f"/tasks/{task['id']}", json={"status": "COMPLETED"}).json()["status"] == "COMPLETED"
        assert not store.due(datetime.now(timezone.utc))


def test_budget_and_duplicate_evaluation(tmp_path, monkeypatch):
    store = SQLiteStore(str(tmp_path / "quota.sqlite3"))
    monkeypatch.setenv("DHOOP_AI_DAILY_CALLS", "1")
    assert reserve_ai_call(store)
    assert not reserve_ai_call(store)
    service = DhoopService(store, ForecastProvider(sample=True))
    store.put("user", "task", {"id":"task", "status":"COMPLETED", "next_check":None})
    assert service.evaluate("user", "task", expected_version=0)["version"] == 1
