"""Persistent cloud photo-analysis jobs; raw images have a short S3 lifetime."""

import json
import os
from datetime import timedelta
from uuid import uuid4

import boto3

from backend.exposure import analyze_prepared_photo, analyze_prepared_views, prepare_image, prepare_views
from backend.models import PhotoGeometry
from backend.store import Conflict, utc_now


def delete_images(s3, bucket, keys):
    for key in keys:
        s3.delete_object(Bucket=bucket, Key=key)


def enqueue_analysis(store, owner, images, geometries):
    return enqueue_prepared(store, owner, prepare_views(images, geometries), [geometry.model_dump(mode="json") for geometry in geometries])


def enqueue_single_photo(store, owner, image, heading, pitch=None, fov=None):
    return enqueue_prepared(store, owner, [prepare_image(image)], [{"heading": heading, "pitch": pitch, "fov": fov}], single=True)


def enqueue_prepared(store, owner, prepared, geometry, single=False):
    bucket = os.environ["DHOOP_PHOTO_BUCKET"]
    queue = os.environ["DHOOP_PHOTO_QUEUE_URL"]
    key = str(uuid4())
    keys = [f"analysis/{key}/{index}.jpg" for index in range(len(prepared))]
    job = {"id": key, "status": "QUEUED", "keys": keys,
           "geometry": geometry, "single": single,
           "aspects": [aspect for _, aspect in prepared],
           "expires_at": int((utc_now() + timedelta(days=1)).timestamp())}
    s3 = boto3.client("s3")
    uploaded = []
    saved = None
    try:
        for object_key, (image, _) in zip(keys, prepared):
            s3.put_object(Bucket=bucket, Key=object_key, Body=image, ContentType="image/jpeg")
            uploaded.append(object_key)
        saved = store.put(owner, "photo_job", job)
        boto3.client("sqs").send_message(QueueUrl=queue, MessageBody=json.dumps({"owner": owner, "job_id": key}))
    except Exception:
        if saved:
            store.delete(owner, "photo_job", key)
        delete_images(s3, bucket, uploaded)
        raise
    return {"job_id": key, "status": "QUEUED"}


def public_job(job):
    return {"job_id": job["id"], "status": job["status"], "result": job.get("result"), "error": job.get("error")}


def process_analysis(store, owner, key, exhausted=False):
    job = store.get(owner, "photo_job", key)
    if not job:
        return
    bucket = os.environ["DHOOP_PHOTO_BUCKET"]
    s3 = boto3.client("s3")
    if job["status"] in {"COMPLETED", "FAILED"}:
        delete_images(s3, bucket, job["keys"])
        return
    if exhausted or job["expires_at"] <= int(utc_now().timestamp()):
        store.put(owner, "photo_job", {**job, "status": "FAILED", "error": "Photo analysis timed out. Please try again."}, job["version"])
        delete_images(s3, bucket, job["keys"])
        return
    # The queue visibility timeout exceeds the worker timeout. A redelivered
    # PROCESSING job can therefore be resumed after a previous invocation fails.
    now = int(utc_now().timestamp())
    if job["status"] == "PROCESSING" and job.get("lease_until", 0) > now:
        raise RuntimeError("Photo analysis is already running")
    try:
        job = store.put(owner, "photo_job", {**job, "status": "PROCESSING", "lease_until": now + 180}, job["version"])
    except Conflict:
        return
    try:
        images = [s3.get_object(Bucket=bucket, Key=object_key)["Body"].read() for object_key in job["keys"]]
        if job.get("single"):
            result = analyze_prepared_photo(images[0], job["aspects"][0], **job["geometry"][0])
        else:
            geometries = [PhotoGeometry.model_validate(geometry) for geometry in job["geometry"]]
            result = analyze_prepared_views(list(zip(images, job["aspects"])), geometries)
        job = store.put(owner, "photo_job", {**job, "status": "COMPLETED", "result": result.model_dump(mode="json")}, job["version"])
    except Conflict:
        return
    except Exception:
        job = store.put(owner, "photo_job", {**job, "status": "FAILED", "error": "Photo analysis failed. Please try again."}, job["version"])
    delete_images(s3, bucket, job["keys"])


def handler(event, context):
    from backend.main import store

    for record in event.get("Records", []):
        body = json.loads(record["body"])
        exhausted = record.get("eventSourceARN") == os.getenv("DHOOP_PHOTO_DLQ_ARN")
        process_analysis(store, body["owner"], body["job_id"], exhausted=exhausted)
