---
name: dhoop-build
description: Plan and execute initial Dhoop implementation or full-project delivery and verification.
---

# Project implementation

## Implementation workflow

First inspect the existing repository and applicable AGENTS.md instructions.

Create a detailed `PLAN.md` covering architecture, implementation phases, data flow, API contracts, database schema, agent tools and cost assumptions.

Then implement the application in this order:

1. Weather integration, photo-assisted exposure profile setup and sunlight prediction engine.
2. Activity evaluation engine.
3. Backend APIs and persistent storage.
4. Strands agent and Gemini integration.
5. Autonomous background monitoring.
6. Frontend design and implementation.
7. Authentication and notifications.
8. AWS infrastructure configuration.
9. Simulation mode.
10. Testing and documentation.

Prioritize the core sunlight forecasting and autonomous monitoring experience.

Use real integrations wherever possible. Clearly identify anything simulated or unverified.

Run builds, type checking, linting and relevant automated tests. Inspect the frontend in a browser at desktop and mobile sizes.

Continue beyond planning and scaffolding until the application is functional and locally verifiable.

Ask before deploying publicly or provisioning paid cloud resources.

The final application should feel like a thoughtfully designed consumer product that people in India would actually use throughout winter.

## Deliverables

- Complete working frontend.
- Complete working backend.
- AWS Strands Agents and Gemini integration.
- Sunlight prediction engine with validated, photo-assisted space exposure profiles and uncertainty-aware activity windows.
- Activity-specific evaluation engine.
- Persistent autonomous monitoring.
- Notification system.
- AWS SAM infrastructure.
- Amplify deployment configuration.
- Local development environment.
- Architecture diagram.
- Database documentation.
- Prediction algorithm documentation.
- API documentation.
- Cost estimation.
- Deployment and teardown instructions.
- Meaningful automated tests.
- Hackathon-ready README.
- Three-minute demonstration script.
