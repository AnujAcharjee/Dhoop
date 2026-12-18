# Architecture

```mermaid
flowchart TD
  U[Household user] --> F[Next.js on Amplify]
  F --> C[Cognito hosted sign-in]
  F --> A[API Gateway HTTP API]
  A --> L[FastAPI Lambda]
  L --> D[(DynamoDB)]
  L --> G[Gemini photo observations and Strands interpretation]
  L --> W[Open-Meteo weather]
  L --> P[Astral and exposure engine]
  L --> Q[SQS evaluation queue]
  E[EventBridge Scheduler] --> S[Due-task Lambda]
  S --> D
  S --> Q
  Q --> B[Evaluation Lambda]
  B --> P
  B --> W
  B --> D
  B --> G
  B --> N[SNS opted-in email]
  Q --> DLQ[Dead-letter queue]
```

The API owns user authentication, input validation, exposure profile edits and task creation. The inference model interprets the user's request and analyzes images, while Python converts confirmed sky geometry into numerical forecasts and activity suitability. The worker owns evaluation revisions, recommendations and history. Local mode uses the same evaluation service with SQLite; a local loop checks due tasks every minute. The cloud scheduler checks due tasks every 15 minutes. A task's next check ordinarily targets 6 AM in its configured timezone or a recheck before an upcoming recommendation.

The cloud database uses one table and an active-task GSI. Queue messages carry a task version to reject duplicate or stale evaluations. Conditional writes protect against concurrent decisions. Notification records prevent repeated alerts for the same committed evaluation. SNS delivery can still be at least once under network failure; verify cloud delivery and retry behavior before production use.

Gemini model calls use a persistent conservative daily reservation budget and a per-agent invocation limit. Image analysis is performed during setup, and only user-confirmed exposure geometry is used for future calculations. The photos are not persisted by Dhoop. The external Gemini service has its own data handling terms.
