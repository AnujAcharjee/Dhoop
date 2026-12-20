# Three-minute hackathon demonstration

Start the backend with `DHOOP_WEATHER=sample` and a separate SQLite file such as `DHOOP_DB=dhoop-demo.sqlite3`. The UI labels sample weather and supports advancing the task clock one day. Configure Gemini credentials for photo analysis during setup. The explicit sample rooftop remains available for an offline demonstration.

**0:00–0:35 — Personal sunlight.** Open the application and compare two previously prepared spaces at the same coordinates with different sky exposure. Switch the space selector and compare expected sunshine under the same weather.

**0:35–1:10 — Exposure setup.** On a phone using HTTPS, detect and confirm the activity spot, enable the compass, confirm the camera direction, take a photo and analyze it with Gemini. Review the automatically estimated sky openings, keeping unseen directions uncertain. Save the space and inspect the day arc, duration range, hourly chart and seven-day outlook.

**1:10–1:55 — Delegate a task.** Ask Dhoop to find time to dry blankets. It interprets the activity and runs the same deterministic exposure and activity engine used in the dashboard. Show the task, timing, environmental decision and activity history. If a window is unavailable, show the monitoring state.

**1:55–2:30 — Autonomous monitoring.** Use Advance demo day. Show the reevaluation record, changed recommendation or continuing monitoring. The sample weather changes across dates. In normal use, the local backend loop or cloud scheduler triggers monitoring even after the frontend closes.

**2:30–3:00 — Notifications and next actions.** Show the in-app notification bell and complete/postpone actions. Emphasize that the forecast is an estimate for this space, based on real solar geometry and weather plus confirmed sky exposure. The demonstration weather is explicitly simulated.
