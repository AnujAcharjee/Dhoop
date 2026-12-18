# Dhoop

Autonomous sunlight forecasting and daily planning for Indian households. Predict personalized winter sunlight and monitor delegated activities even when the browser is closed.

## Project rules

Read the relevant rules before changing their scope.

- [Product](.agents/rules/product.md) — vision, core features, user goals.
- [Architecture](.agents/rules/architecture.md) — stack, data flow, storage, repository layout.
- [Operations](.agents/rules/operations.md) — budget, security, reliability.

## Skills

Load the matching `SKILL.md` under `.agents/skills/` for each implementation task.

- `dhoop-sunlight-engine` — forecasts, solar calculations, activity evaluation.
- `dhoop-agent` — Strands, Gemini, tasks, background jobs, notifications.
- `dhoop-frontend` — UI, localization, accessibility.
- `dhoop-demo` — simulation and hackathon demonstration.
- `dhoop-build` — initial plan, implementation order, deliverables, verification.

## Working conventions

Inspect existing code and configuration. Keep changes focused and verify affected functionality. Use concise, imperative commit subjects. Keep secrets out of Git. Obtain approval before public deployment or provisioning paid cloud resources.

The user authorizes local Git commits in this repository without per-commit confirmation. Commit each verified implementation milestone separately. Inspect the staged diff before committing.

