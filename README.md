# Dhoop

**Plan your day around the sun.** Personalized sunlight forecasting and autonomous daily planning for Indian households.

<p>
  <a href="https://dhoop-b1s3p7.amplify.app/"><kbd>Live App</kbd></a>
  <a href="https://github.com/AnujAcharjee/Dhoop"><kbd>Source</kbd></a>
  <a href="LICENSE"><kbd>License</kbd></a>
</p>

## Overview

Dhoop estimates when direct sunlight reaches a specific balcony, rooftop, terrace, courtyard, or room window. By combining solar geometry, site orientation, photo-assisted sky analysis, and local weather forecasts, it recommends practical windows for everyday activities and continues monitoring them in the background.

## Features

- **Personalized Sunlight Windows:** Calculates expected direct sunlight duration, sunrise/sunset times, and an interactive hourly sun arc for each saved space.
- **Guided Space Setup:** Uses device location, outward compass direction, and photo-assisted sky analysis (via Gemini) to model site exposure.
- **Autonomous Task Monitoring:** Evaluates natural-language requests (drying laundry, blankets, sitting in the sun, plant care) and sends email notifications when conditions match.
- **Inline Agent Activity:** Displays chronological evaluation steps, status updates, and on-demand re-checks on each task.
- **Bilingual Interface:** Supports English and Hindi across core navigation and controls.
- **Live and Sample Modes:** Runs against live Open-Meteo forecasts or a deterministic `sample` mode for offline testing.

## AWS Architecture

```mermaid
flowchart LR
  subgraph Client
    User["Household Browser"]
    Amplify["AWS Amplify (Next.js)"]
    Cognito["Amazon Cognito"]
  end

  subgraph API["API & Storage"]
    ApiGw["API Gateway (HTTP API)"]
    ApiFn["API Lambda (FastAPI)"]
    DDB[("DynamoDB")]
    S3[("S3 (Photos)")]
  end

  subgraph Async["Background Workers"]
    SQS["SQS Queues"]
    Schedule["EventBridge Scheduler"]
    SchedFn["Scheduler Lambda"]
    WorkerFn["Worker & Photo Lambdas"]
    SNS["Amazon SNS"]
  end

  subgraph External["External Services"]
    OpenMeteo["Open-Meteo API"]
    Gemini["Gemini via Strands"]
  end

  User --> Amplify
  User <--> Cognito
  Amplify --> ApiGw
  Cognito -.-> ApiGw
  ApiGw --> ApiFn
  ApiFn --> DDB
  ApiFn --> S3
  ApiFn --> SQS

  Schedule --> SchedFn --> SQS
  SQS --> WorkerFn
  WorkerFn --> DDB
  WorkerFn --> SNS
  WorkerFn --> OpenMeteo
  WorkerFn --> Gemini
```

Infrastructure is defined with AWS SAM in [infrastructure/template.yaml](infrastructure/template.yaml) and deployed via [.github/workflows/deploy.yml](.github/workflows/deploy.yml).

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js, TypeScript, Tailwind CSS, AWS Amplify |
| Backend | Python 3.13, FastAPI, Mangum, AWS Lambda, API Gateway |
| AI & Agent | AWS Strands Agents SDK, Google Gemini API |
| Solar & Weather | Astral solar geometry, Open-Meteo API |
| AWS Services | Cognito, DynamoDB, S3, SQS, EventBridge Scheduler, SNS, CloudWatch |
| Infrastructure | AWS SAM, CloudFormation, GitHub Actions |

## How to Run Locally

### Prerequisites

- Python 3.13
- Node.js 22 and npm

### 1. Backend

From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
$env:DHOOP_WEATHER = 'live'
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

- Copy `.env.example` to `.env` to configure `GEMINI_API_KEY`, `GEMINI_MODEL`, and `DHOOP_WEATHER`.
- Set `$env:DHOOP_WEATHER = 'sample'` to run in offline demo mode.
- Interactive API docs are served at `http://localhost:8000/docs`.

### 2. Frontend

In a second terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:3000`. Device geolocation and compass access require HTTPS or `localhost`.

### 3. Verification

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -q
Push-Location frontend
npm run typecheck
npm run build
Pop-Location
```

## Project Structure

```text
Dhoop/
├── backend/            FastAPI app, solar calculations, weather adapter, task engine, workers, tests
├── frontend/           Next.js client, guided space setup, forecast view, task dashboard
├── infrastructure/     AWS SAM templates, bootstrap stack, build and deployment scripts
├── .github/workflows/  CI and AWS deployment workflows
├── amplify.yml         AWS Amplify build configuration
├── .env.example        Environment variable template
├── LICENSE             MIT License
└── README.md           Project documentation
```

## Rights

Licensed under the [MIT License](LICENSE).

Weather data is attributed to [Open-Meteo](https://open-meteo.com/en/docs). Sunlight estimates are forecast approximations based on weather resolution and the saved space profile.
