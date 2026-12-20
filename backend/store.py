import json
import os
import sqlite3
from datetime import datetime, timezone


class Conflict(RuntimeError):
    pass


class SQLiteStore:
    def __init__(self, path: str):
        self.path = path
        with self.connect() as conn:
            conn.execute("CREATE TABLE IF NOT EXISTS records (owner TEXT, kind TEXT, id TEXT, version INTEGER, payload TEXT, due TEXT, PRIMARY KEY(owner, kind, id))")
            conn.execute("CREATE INDEX IF NOT EXISTS due_index ON records(kind, due)")

    def connect(self):
        return sqlite3.connect(self.path, timeout=10)

    def get(self, owner, kind, key):
        with self.connect() as conn:
            row = conn.execute("SELECT payload FROM records WHERE owner=? AND kind=? AND id=?", (owner, kind, key)).fetchone()
        return json.loads(row[0]) if row else None

    def list(self, owner, kind, consistent=False):
        with self.connect() as conn:
            rows = conn.execute("SELECT payload FROM records WHERE owner=? AND kind=? ORDER BY id", (owner, kind)).fetchall()
        return [json.loads(row[0]) for row in rows]

    def put(self, owner, kind, record, expected=None):
        key = record["id"]
        version = (expected or 0) + 1
        payload = {**record, "version": version}
        with self.connect() as conn:
            if expected is None:
                try:
                    conn.execute("INSERT INTO records VALUES (?, ?, ?, ?, ?, ?)", (owner, kind, key, version, json.dumps(payload), payload.get("next_check")))
                except sqlite3.IntegrityError as exc:
                    raise Conflict("Record already exists") from exc
            else:
                result = conn.execute("UPDATE records SET version=?, payload=?, due=? WHERE owner=? AND kind=? AND id=? AND version=?", (version, json.dumps(payload), payload.get("next_check"), owner, kind, key, expected))
                if result.rowcount != 1:
                    raise Conflict("Record changed")
        return payload

    def delete(self, owner, kind, key):
        with self.connect() as conn:
            conn.execute("DELETE FROM records WHERE owner=? AND kind=? AND id=?", (owner, kind, key))

    def due(self, now):
        with self.connect() as conn:
            rows = conn.execute("SELECT owner, payload FROM records WHERE kind='task' AND due<=?", (now.isoformat(),)).fetchall()
        return [(owner, json.loads(payload)) for owner, payload in rows]


class DynamoStore:
    def __init__(self, table):
        import boto3
        self.table = boto3.resource("dynamodb").Table(table)

    def get(self, owner, kind, key):
        item = self.table.get_item(Key={"pk": owner, "sk": f"{kind}#{key}"}, ConsistentRead=True).get("Item")
        return json.loads(item["payload"]) if item else None

    def list(self, owner, kind, consistent=False):
        from boto3.dynamodb.conditions import Key
        args = {"KeyConditionExpression": Key("pk").eq(owner) & Key("sk").begins_with(f"{kind}#"), "ConsistentRead": consistent}
        records = []
        while True:
            page = self.table.query(**args)
            records.extend(json.loads(item["payload"]) for item in page["Items"])
            if "LastEvaluatedKey" not in page:
                return records
            args["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def put(self, owner, kind, record, expected=None):
        from botocore.exceptions import ClientError
        version = (expected or 0) + 1
        payload = {**record, "version": version}
        item = {"pk": owner, "sk": f"{kind}#{record['id']}", "version": version, "payload": json.dumps(payload)}
        if record.get("expires_at"):
            item["expires_at"] = record["expires_at"]
        if kind == "task" and record.get("next_check"):
            item.update({"due_pk": "ACTIVE", "due_sk": record["next_check"]})
        condition = {"ConditionExpression": "attribute_not_exists(pk)"} if expected is None else {"ConditionExpression": "#v = :old", "ExpressionAttributeNames": {"#v": "version"}, "ExpressionAttributeValues": {":old": expected}}
        try:
            self.table.put_item(Item=item, **condition)
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise Conflict("Record changed") from exc
            raise
        return payload

    def delete(self, owner, kind, key):
        self.table.delete_item(Key={"pk": owner, "sk": f"{kind}#{key}"})

    def due(self, now):
        from boto3.dynamodb.conditions import Key
        args = {"IndexName": "DueIndex", "KeyConditionExpression": Key("due_pk").eq("ACTIVE") & Key("due_sk").lte(now.isoformat())}
        records = []
        while True:
            page = self.table.query(**args)
            records.extend((item["pk"], json.loads(item["payload"])) for item in page["Items"])
            if "LastEvaluatedKey" not in page:
                return records
            args["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def create_store():
    table = os.getenv("DHOOP_TABLE")
    return DynamoStore(table) if table else SQLiteStore(os.getenv("DHOOP_DB", "dhoop.sqlite3"))


def utc_now():
    return datetime.now(timezone.utc)
