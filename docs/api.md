# API and persistence

Development OpenAPI schema: `/docs` and `/openapi.json`. Production endpoints require a Cognito access token in `Authorization: Bearer …`, with identity and client checked on the backend. The health endpoint is public.

| Endpoint | Methods | Purpose |
|---|---|---|
| `/health` | GET | Service and weather mode |
| `/spaces` | GET, POST | List and create physical exposure profiles |
| `/spaces/{id}` | GET, PUT, DELETE | Read/update/delete a space |
| `/spaces/{id}/forecast` | GET | Hourly and daily site estimates |
| `/exposure/analyze` | POST | Multipart `image`, `heading`, optional `pitch`, `fov`, `consent` |
| `/tasks` | GET, POST | Create or list natural-language requests |
| `/tasks/{id}` | GET, PATCH | Read, update requirements or lifecycle status |
| `/tasks/{id}/evaluate` | POST | Trigger evaluation |
| `/tasks/{id}/history` | GET | Saved evaluation history |
| `/notifications` | GET | In-app alerts |
| `/preferences` | GET, PUT | Language and opted-in email delivery |
| `/demo/advance` | POST | Advance the local sample-mode task clock |

Example create-space body:

```json
{"name":"South balcony","latitude":22.5726,"longitude":88.3639,"timezone":"Asia/Kolkata","kind":"balcony","sectors":[{"heading":180,"width":120,"min_elevation":15,"max_elevation":70}],"complete":true,"source":"manual"}
```

Example task body: `{"space_id":"SPACE_ID","message":"Find 3 hours of sunlight for my blankets tomorrow"}`. A structured `requirements` value can be provided instead of automatic interpretation.

## Storage scheme

The DynamoDB partition key `pk` is the authenticated owner identifier for user data; `sk` is `kind#id`. Payloads are JSON, with a separate numeric `version` for conditional revisions. The SQLite store mirrors the same owner/kind/id model. System cache and quota records use reserved system partitions with TTL in DynamoDB.

| Kind | Identifier | Content |
|---|---|---|
| space | UUID | Confirmed exposure profile and revision |
| task | UUID | User request, space, requirements, state, recommendation, due time |
| history:{taskId} | ISO time and task version | Evaluation steps and decision |
| notification | task ID and task version | Deduplicated in-app message |
| preferences | main | Language, email opt-in and internal topic reference |
| forecast | coordinate/timezone hash | Weather cache and expiry |
| ai_budget | UTC day | Reserved model invocation budget |

The sparse `DueIndex` uses `due_pk=ACTIVE` and UTC `due_sk=next_check` for active tasks. Terminal tasks omit the index keys. Forecast retrieval is shared by rounded coordinates and timezone; exposure and evaluation data are user-specific. The in-memory calculation cache includes the owner, space ID, profile version and weather retrieval timestamp.
