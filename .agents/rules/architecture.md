# Architecture and stack

## Technology stack

| Component | Technology |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind CSS |
| Frontend deployment | AWS Amplify |
| Backend | Python, FastAPI, Mangum |
| Backend hosting | AWS Lambda |
| API | Amazon API Gateway HTTP API |
| Authentication | Amazon Cognito |
| Agent framework | AWS Strands Agents SDK |
| LLM orchestration | Google Gemini API |
| Database | Amazon DynamoDB |
| Background jobs | Amazon SQS |
| Scheduled execution | Amazon EventBridge Scheduler |
| Notifications | Amazon SNS email |
| Weather and solar data | Open-Meteo API |
| Solar calculations | Astral or an equivalent reliable library |
| Infrastructure | AWS SAM |
| Monitoring | Amazon CloudWatch |

Use the native Strands Agents Gemini integration.
Select a currently supported, economical Gemini Flash-Lite model and keep its model ID configurable.

Do not use Vercel or Amazon Bedrock.

## System architecture

Implement an event-driven serverless architecture.

```text
                 User
                   |
          Next.js on Amplify
                   |
            API Gateway
                   |
           AWS Lambda API
              /        \
       DynamoDB        SQS
                         |
                  Agent Worker
                         |
                  Strands Agents
                         |
                   Gemini API
                         |
        +----------------+----------------+
        |                |                |
   Weather Tools    Solar Engine    Activity Tools
        |                |                |
   Open-Meteo      Sun Position      Evaluation
        |                |                |
        +----------------+----------------+
                         |
                     Decision
                         |
              DynamoDB + Notifications

       EventBridge Scheduler
                 |
         Monitoring Lambda
                 |
                SQS
                 |
           Agent Worker
```

The application must continue monitoring active requests when the user closes the browser.

## Database design

Use DynamoDB for:

- User profiles.
- Saved locations and exposure profiles for individual spaces (coordinates, timezone, space type, activity spot, confirmed open-sky headings, angular obstruction/sky visibility estimates, coverage, provenance, uncertainty and profile version).
- Activity requests.
- Weather forecast cache.
- Sunlight calculations.
- Agent evaluation history.
- Notification history.
- User feedback.

Design appropriate partition keys, sort keys, secondary indexes and TTL policies.

Efficiently retrieve pending tasks using a next-evaluation index.

Share cached weather forecasts between nearby users while keeping household preferences and exposure profiles personalized. Key exposure calculations by location, forecast version, space/profile version and calculation version. Link tasks to the selected saved space. Invalidate affected recommendations when its exposure profile changes.

Use a server-side multimodal Gemini call to extract structured observations from uploaded images during exposure setup or updates. Validate and confirm the observations before saving an exposure profile. Reuse the profile for scheduled evaluations.

## Repository structure

```text
dhoop/
├── frontend/
├── backend/
│   ├── api/
│   ├── agents/
│   ├── tools/
│   ├── sunlight/
│   ├── activities/
│   ├── services/
│   ├── workers/
│   ├── models/
│   └── tests/
├── infrastructure/
├── docs/
├── .env.example
└── README.md
```

Keep the sunlight prediction engine independent of the agent framework and AWS infrastructure.

Support local development without requiring a complete cloud deployment.
