---
name: dhoop-agent
description: Implement Dhoop Strands and Gemini tools, task lifecycle, scheduling, autonomous monitoring and proactive notifications.
---

# Autonomous agent

## Agent architecture

Implement a single autonomous Strands agent using Gemini as the reasoning and orchestration model.

Expose real callable tools with typed inputs and validated outputs.

| Tool | Responsibility |
|---|---|
| `get_user_profile` | Retrieve household preferences |
| `get_exposure_profile` | Retrieve the selected space's confirmed orientation, sky visibility, obstacles and uncertainty |
| `get_weather_forecast` | Retrieve environmental forecasts |
| `get_sunlight_forecast` | Retrieve calculated sunlight availability |
| `get_solar_position` | Calculate location-specific solar position |
| `get_air_quality` | Retrieve relevant air quality information |
| `evaluate_activity` | Evaluate activity-specific requirements |
| `compare_days` | Compare upcoming opportunities |
| `find_suitable_window` | Identify appropriate time intervals |
| `get_task_history` | Retrieve previous evaluations |
| `update_task` | Persist decisions and status |
| `schedule_recheck` | Set the next evaluation time |
| `notify_user` | Deliver relevant notifications |

Gemini should orchestrate the tools and interpret the user's goals.

Python should handle deterministic numerical calculations and enforce constraints.

Validate all model decisions before executing actions.

The agent must be capable of:

- Understanding natural language.
- Extracting activity requirements.
- Asking necessary clarification questions.
- Comparing multiple days.
- Remembering unresolved requests.
- Reconsidering previous recommendations.
- Handling deadlines.
- Providing alternatives.
- Taking action through tools.
- Sending proactive notifications.

## Autonomous monitoring workflow

When a user creates a task:

1. Extract the activity, selected space, required direct sunlight duration/intensity, timing, deadline and preferences. Resolve the saved exposure profile. Ask only necessary questions about missing requirements or ambiguous location/exposure inputs.
2. Save the task in DynamoDB.
3. Queue an immediate agent evaluation.
4. Retrieve the latest seven-day forecast.
5. Retrieve the space-specific sunlight forecast from the deterministic engine, combining weather, solar position and the confirmed exposure profile. Evaluate suitable activity windows, distinguishing site shading from weather limitations and reporting uncertainty. Use appropriately qualified estimates when profile details are incomplete.
6. Compare available opportunities.
7. Save the recommendation or continue monitoring.
8. Re-evaluate pending tasks every morning at 6 AM IST.
9. Recheck upcoming recommendations shortly before the suggested activity.
10. Notify the user when a suitable opportunity is found.
11. Revise the recommendation if conditions deteriorate or the selected exposure profile changes.
12. Continue monitoring until completion, cancellation or deadline expiry.

Support recurring tasks such as daily sunlight briefings.

Use EventBridge to trigger background processing and SQS to distribute evaluation jobs.

Persist agent memory and task state in DynamoDB between executions.

## Example agent behaviour

User:

> I want to wash two heavy blankets. Find a suitable day this week.

Monday:

> Limited sunshine and high humidity. The agent keeps monitoring.

Tuesday:

> Tomorrow appears suitable. The agent schedules another forecast check.

Wednesday morning:

> Conditions remain favourable. Start washing by 9 AM to make use of approximately five hours of expected sunshine.

Wednesday afternoon:

> Rain probability has increased. The agent alerts the user to bring the blankets under cover.

## Task lifecycle

Implement the following states:

- CREATED
- MONITORING
- RECOMMENDED
- POSTPONED
- IN_PROGRESS
- COMPLETED
- CANCELLED
- EXPIRED

Support one-time and recurring tasks.

Prevent duplicate notifications, conflicting task updates and stale recommendations.

Allow users to accept, postpone, modify, complete or cancel tasks.
