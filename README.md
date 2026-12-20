# Dhoop · Plan your day around the sun

Dhoop helps households in India estimate the sunlight reaching a specific balcony, rooftop, courtyard or terrace. Tell it what you need sunlight for and it evaluates upcoming opportunities, saves recommendations and monitors unresolved tasks in the background.

## Run locally on Windows

Prerequisites: Python 3.13, Node.js 22, npm. From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
$env:DHOOP_WEATHER = 'live'
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:3000`. Interactive API documentation is at `http://localhost:8000/docs`. Local mode uses SQLite and a local development identity, with a background evaluator running while the backend process is alive. The default weather source is Open-Meteo. Use `DHOOP_WEATHER=sample` for a labeled, repeatable demo with no weather-network dependency.

Configure `GEMINI_API_KEY` to enable required photo analysis during new space setup and Strands/Gemini planning. Choose `GEMINI_MODEL` if needed. Keep credentials server-side. New spaces require confirmed device location, compass direction and photo analysis. Mobile geolocation and compass access require a secure browser context (HTTPS or localhost). Existing spaces and the explicit sample-weather rooftop demo still support the deterministic activity engine without Gemini.

For persistent local configuration, copy `.env.example` to `.env` and populate the required values. Explicit shell environment variables take precedence. Sample mode uses a manually advanced clock; live mode performs automatic scheduled checks.

## Verification

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q
cd frontend
npm run typecheck
npm run build
```

## Project layout

- `backend/` — FastAPI, Astral exposure calculations, Open-Meteo adapter, activity scoring, persistence and background worker.
- `frontend/` — Next.js client, guided exposure setup, interactive forecast and task dashboard.
- `infrastructure/` — AWS SAM deployment template, Cognito, DynamoDB, Lambda, SQS and EventBridge.
- `PLAN.md` — implementation architecture and milestones.
- [System architecture](docs/architecture.md), [prediction method](docs/prediction.md), [API and storage](docs/api.md), [deployment and estimates](docs/deployment.md), [demo script](docs/demo.md).

Open-Meteo data is attributed to [Open-Meteo](https://open-meteo.com/en/docs). Local household sunshine estimates depend on weather forecast resolution and the completeness of the user's exposure profile.
