from datetime import datetime, timezone
import io
import json
from types import SimpleNamespace

from fastapi.testclient import TestClient
from PIL import Image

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


def test_delete_space_cancels_linked_tasks_only_after_confirmation(tmp_path, monkeypatch):
    store = SQLiteStore(str(tmp_path / "delete.sqlite3"))
    service = DhoopService(store, ForecastProvider(sample=True))
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setattr(main, "service", service)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with TestClient(main.app) as client:
        profile = {"name": "Terrace", "latitude": 22.57, "longitude": 88.36, "kind": "rooftop", "complete": True, "sectors": [{"heading": 0, "width": 360}]}
        space = client.post("/spaces", json=profile).json()
        other_space = client.post("/spaces", json=profile).json()
        task = client.post("/tasks", json={"space_id": space["id"], "message": "Dry blankets"}).json()
        other_task = client.post("/tasks", json={"space_id": other_space["id"], "message": "Dry clothes"}).json()
        path = f"/spaces/{space['id']}"
        assert client.delete(path).status_code == 409
        assert client.get(path).status_code == 200
        assert client.get(f"/tasks/{task['id']}").json()["next_check"]
        assert client.delete(path, params={"cancel_tasks": True}).status_code == 204
        assert client.get(path).status_code == 404
        cancelled = client.get(f"/tasks/{task['id']}").json()
        assert cancelled["status"] == "CANCELLED"
        assert cancelled["next_check"] is None
        assert cancelled["recommendation"] is None
        assert client.get(f"/tasks/{task['id']}/history").json()
        assert client.get(f"/tasks/{other_task['id']}").json()["next_check"]
        assert client.get(f"/spaces/{other_space['id']}").status_code == 200
        assert client.patch(f"/tasks/{task['id']}", json={"status": "MONITORING"}).status_code == 404


def test_four_view_analysis_combines_all_directions(tmp_path, monkeypatch):
    from google import genai

    store = SQLiteStore(str(tmp_path / "four-views.sqlite3"))
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    calls = []

    def generate_content(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(text=json.dumps({
            "description": "Four-direction assessment",
            "obstacles": ["Wall"],
            "visible_sky": "Open portions of the sky",
            "questions": [],
            "views": [{"view": i, "description": f"View {i}", "sky_columns": [{"x": 0.5, "top": 0, "bottom": 0.5}]} for i in range(1, 5)],
        }))

    monkeypatch.setattr(genai, "Client", lambda **kwargs: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    geometries = [{"heading": i * 90, "pitch": 0, "fov": 65, "sensor_confirmed": True} for i in range(4)]
    image = io.BytesIO()
    Image.new("RGB", (100, 100), "skyblue").save(image, format="JPEG")
    files = [("images", (f"view-{i}.jpg", image.getvalue(), "image/jpeg")) for i in range(4)]
    with TestClient(main.app) as client:
        incomplete = client.post("/exposure/analyze-views", files=files[:3], data={"consent": "true", "geometry": json.dumps(geometries)})
        assert incomplete.status_code == 400
        response = client.post("/exposure/analyze-views", files=files, data={"consent": "true", "geometry": json.dumps(geometries)})
        assert response.status_code == 200, response.text
        assert len(calls) == 1
        assert sum(not isinstance(part, str) for part in calls[0]["contents"]) == 4
        result = response.json()
        assert len(result["views"]) == 4
        assert [sector["heading"] for sector in result["suggested_sectors"]] == [0, 90, 180, 270]


def test_cloud_photo_job_returns_without_gemini_and_cleans_images(tmp_path, monkeypatch):
    from backend import photo_jobs

    store = SQLiteStore(str(tmp_path / "photo-job.sqlite3"))
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("DHOOP_PHOTO_BUCKET", "test-photo-bucket")
    monkeypatch.setenv("DHOOP_PHOTO_QUEUE_URL", "test-photo-queue")
    objects = {}
    messages = []

    class FakeS3:
        def put_object(self, **kwargs):
            objects[kwargs["Key"]] = kwargs["Body"]

        def get_object(self, **kwargs):
            return {"Body": io.BytesIO(objects[kwargs["Key"]])}

        def delete_object(self, **kwargs):
            objects.pop(kwargs["Key"], None)

    sqs = SimpleNamespace(send_message=lambda **kwargs: messages.append(json.loads(kwargs["MessageBody"])))
    monkeypatch.setattr(photo_jobs.boto3, "client", lambda service: FakeS3() if service == "s3" else sqs)
    calls = []

    def analyze(prepared, geometries):
        calls.append((prepared, geometries))
        return SimpleNamespace(model_dump=lambda **kwargs: {"description": "Processed"})

    monkeypatch.setattr(photo_jobs, "analyze_prepared_views", analyze)
    image = io.BytesIO()
    Image.new("RGB", (100, 100), "skyblue").save(image, format="JPEG")
    files = [("images", (f"view-{i}.jpg", image.getvalue(), "image/jpeg")) for i in range(4)]
    geometries = [{"heading": i * 90, "pitch": 0, "fov": 65, "sensor_confirmed": True} for i in range(4)]
    with TestClient(main.app) as client:
        response = client.post("/exposure/analyze-views", files=files, data={"consent": "true", "geometry": json.dumps(geometries)})
        assert response.status_code == 202, response.text
        job_id = response.json()["job_id"]
        assert len(objects) == 4
        assert not calls
        assert client.get(f"/exposure/jobs/{job_id}").json()["status"] == "QUEUED"
        message = messages[0]
        photo_jobs.process_analysis(store, message["owner"], message["job_id"])
        photo_jobs.process_analysis(store, message["owner"], message["job_id"])
        result = client.get(f"/exposure/jobs/{job_id}").json()
        assert result["status"] == "COMPLETED"
        assert result["result"] == {"description": "Processed"}
        assert len(calls) == 1
        assert not objects

        single_calls = []

        def analyze_single(image, aspect, heading, pitch, fov):
            single_calls.append((heading, pitch, fov))
            return SimpleNamespace(model_dump=lambda **kwargs: {"description": "Window", "suggested_sectors": []})

        monkeypatch.setattr(photo_jobs, "analyze_prepared_photo", analyze_single)
        single = client.post("/exposure/analyze", files={"image": ("window.jpg", image.getvalue(), "image/jpeg")}, data={"consent": "true", "heading": "270"})
        assert single.status_code == 202, single.text
        assert len(objects) == 1 and not single_calls
        message = messages[-1]
        photo_jobs.process_analysis(store, message["owner"], message["job_id"])
        result = client.get(f"/exposure/jobs/{message['job_id']}").json()
        assert result["status"] == "COMPLETED"
        assert result["result"]["suggested_sectors"] == []
        assert single_calls == [(270, None, None)]
        assert not objects
