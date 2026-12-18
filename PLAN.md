# Dhoop implementation plan

## Architecture

Next.js/TypeScript/Tailwind on Amplify talks to FastAPI via API Gateway HTTP API and Lambda/Mangum. Cognito supplies identity. Open-Meteo supplies seven-day environmental forecasts. Astral provides solar geometry. Gemini analyzes space photographs once during setup and Strands orchestrates natural-language task interpretation. Python computes sunlight and activity suitability deterministically. DynamoDB stores user-owned spaces, tasks and evaluations. SQS and EventBridge drive monitoring when the browser is closed. SNS handles opted-in notifications. Local development uses SQLite and a Python monitoring loop, with clearly labeled sample weather and a controllable demonstration clock.

## Implementation milestones

1. Weather adapter, typed exposure profiles, photo observations and deterministic solar engine with fixtures and tests.
2. Activity requirements and continuous-window ranking, including uncertainty and deadlines.
3. FastAPI endpoints, persistent spaces/tasks, evaluation history, optimistic concurrency and local database.
4. Gemini image analysis and native Strands Gemini agent with validated tools; deterministic fallback.
5. Background queue processing, recurring evaluations, stale recommendation revision and notification deduplication.
6. Next.js responsive application, guided space setup, personalized dashboard, forecast and task flows; English/Hindi core UI.
7. Cognito JWT verification, SNS integration and user preferences.
8. SAM and Amplify configuration with least-privilege permissions, DLQ, schedules and throttling.
9. Reproducible multi-day simulation and agent activity history.
10. Integration checks, deployment/teardown instructions, cost model and demo script.

Commit each verified milestone independently. Local operation must work without cloud credentials; production configuration must fail closed when required credentials are missing.

## Data flow

1. User confirms coordinates, compass orientation, visible sky and obstructions, optionally uploading photos. Gemini returns observations for confirmation; raw photos are transient by default.
2. Store a versioned exposure profile; fetch weather keyed by location and forecast issue time.
3. For each forecast hour, sample sun azimuth/elevation, intersect with confirmed visible sectors and account for direct/diffuse radiation. Bound expected sunshine overlap with uncertain weather and sky coverage.
4. Rank consecutive intervals against structured activity requirements, temperature, humidity, wind, precipitation and direct sun needs. Explain limitations and alternatives.
5. Persist task and next evaluation time, enqueue immediate evaluation, record decisions, deduplicate notifications and recheck recommendations before their start.

## API contract

| Method | Path | Purpose |
|---|---|---|
| GET | /health | Service status |
| GET/POST | /spaces | List and create confirmed spaces |
| GET/PUT/DELETE | /spaces/{id} | Read, update or remove a space |
| POST | /exposure/analyze | Validate uploaded image and return observations |
| GET | /spaces/{id}/forecast | Site-specific hourly and daily forecast |
| GET/POST | /tasks | List and create delegated activity requests |
| GET/PATCH | /tasks/{id} | Read or update task lifecycle |
| GET | /tasks/{id}/history | Evaluation history |
| POST | /tasks/{id}/evaluate | Request immediate reevaluation |
| GET/PUT | /preferences | Notification and language preferences |

All owned identifiers resolve against the authenticated user. Local sample mode is explicitly identified. API timestamps are ISO 8601, persisted in UTC and displayed in the space's timezone.

## Storage and concurrency

Use logical keys USER#{userId}/SPACE#{spaceId}, USER#{userId}/TASK#{taskId}, TASK#{taskId}/EVAL#{timestamp}, USER#{userId}/NOTIFICATION#{dedupeKey}, USER#{userId}/PREFERENCES. A due-task GSI keys active tasks by status and next evaluation time. Store task revision, profile version, deadline, evaluation result and next check. Conditional writes prevent obsolete revisions and duplicate notifications. Weather cache keys include coordinates, variables and provider/model, with expiration; derived predictions include profile and algorithm versions. SQLite mirrors these concepts for local verification.

## Agent tools

Retrieve user and exposure profile, weather and sunlight forecasts, solar position, air quality, evaluate activity, compare days, find suitable windows, retrieve task history, update task, schedule recheck and notify user. Restrict tools to the owned task and validate proposed actions in application code. Routine reevaluations use deterministic calculations and small summaries.

## Cost assumptions

Target around 100 daily active users. Use on-demand serverless services, short provider timeouts, cached forecast/profile results, limited AI iterations, compact tool responses and configurable daily AI spending limits. Measure actual invocations, tokens, database reads/writes, notification deliveries and storage. Recheck provider prices against official pricing before deployment; account for region, free tier eligibility and image tokens. No paid resources are provisioned during local development.

## Verification

Test angular wraparound, overhead cover, east/west orientation, unknown sky, weather interval bounds, activity windows, deadlines, ownership, asynchronous retries and repeat notification prevention. Compare estimated site sunshine with labeled observations when available; distinguish simulated fixtures from measured accuracy. Run backend tests, frontend typecheck/build and desktop/mobile browser checks. Verify cloud configuration locally before authorized deployment.
