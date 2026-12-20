# Sunlight estimation

## Inputs

For a new space, the app detects device coordinates and timezone, asks the user to confirm their location and direction, and requires a photo of that view. Gemini estimates visible-sky columns. Using the confirmed heading, phone tilt and approximate 65° horizontal field of view, a pinhole projection populates the draft angular sectors for review. Visible sectors contain a north-clockwise heading, angular width, minimum solar elevation (horizon obstacles), and maximum solar elevation (overhead cover). A complete profile declares other directions blocked; otherwise they are unknown. Multiple sectors allow distinct openings. A single uncalibrated photo cannot determine absolute angles or hidden surroundings reliably.

## Calculation

Astral computes solar azimuth and elevation for every 5-minute midpoint in the preceding hourly weather interval. Let `G` be confirmed visible seconds, `U` unknown visible seconds and `S` forecast sunshine seconds. With `T = 3600`:

- Lower direct sunshine bound = `max(0, G + S - T)`.
- Upper bound = `min(S, G + U)`.
- Central estimate = `(G + U/2) × S/T`, assuming uniform sunshine timing and half visibility in unknown sectors.

The central estimate is a heuristic. It does not resolve when sunshine occurs inside the hour. Expected direct irradiance on a horizontal surface averages `DNI × sin(solar elevation)` across visible rays, weighting unknown rays by 0.5. Estimated diffuse radiation uses an isotropic-sky view factor weighted by the horizontal incidence and solid angle for a complete profile. Diffuse irradiance remains unknown for incomplete geometry. Cloud effects already represented in the weather radiation forecast are not applied a second time.

Hourly score is `min(100, 70 × estimated_sunshine_seconds/3600 + 30 × min(direct_Wm2/300, 1))`, rounded to an integer. Intensity bands use expected direct irradiance thresholds 25, 100, 250 and 450 W/m². Daily summaries aggregate hourly sunshine ranges and show computed Astral sunrise and sunset. Activity evaluation ranks continuous hourly windows by score and checks the requested duration, direct sunshine, intensity, time constraints, rain, wind, humidity, and comfort/AQI where relevant.

Reference documentation: [Open-Meteo weather variables](https://open-meteo.com/en/docs), [Astral solar calculations](https://astral.readthedocs.io/en/latest/package.html), [Gemini image understanding](https://ai.google.dev/gemini-api/docs/image-understanding).

## Validation and limitations

Tests cover east/west orientation under identical weather, heading wraparound, overhead shading, incomplete exposure, bounds and activity deadlines. Live weather retrieval was verified against Open-Meteo. Without field observations, this is an uncalibrated estimate of site sunlight, and field accuracy cannot yet be claimed. Collect independent observed start/end times and total direct sunshine duration at representative spaces, use mean absolute error and window timing error, and benchmark against an unobstructed weather-only baseline. Local wind, indoor conditions, building geometry, reflections and changing foliage may differ from the regional weather forecast. The system provides environmental suitability estimates for activities.
