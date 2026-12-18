import json

from backend.main import service
from backend.store import Conflict


def handler(event, context):
    for record in event.get("Records", []):
        body = json.loads(record["body"])
        try:
            service.evaluate(body["owner"], body["task_id"], expected_version=body.get("version"))
        except Conflict:
            continue
    return {"status": "ok"}


def schedule(event, context):
    service.run_due()
    return {"status": "ok"}
