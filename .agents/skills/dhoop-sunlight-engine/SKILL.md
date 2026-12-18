---
name: dhoop-sunlight-engine
description: Implement or validate weather integration, photo-assisted sky exposure, solar geometry, personalized sunlight forecasts and activity suitability.
---

# Sunlight and activity evaluation

## Sunlight prediction engine

Build a dedicated Python module responsible for numerical calculations.

Use actual weather forecast data from Open-Meteo.

Official documentation: https://open-meteo.com/en/docs

Retrieve relevant hourly variables:

- Sunshine duration.
- Direct solar radiation.
- Shortwave radiation.
- Diffuse radiation.
- Direct normal irradiance.
- Cloud cover.
- Low cloud cover.
- Temperature.
- Apparent temperature.
- Relative humidity.
- Wind speed.
- Visibility.
- Precipitation probability.
- Weather codes.
- Sunrise and sunset.

Integrate air quality data where relevant to outdoor activities.

### Daylight duration

Calculate the astronomical duration between sunrise and sunset.

### Expected sunshine duration

Aggregate forecasted sunshine duration throughout the day.

### Useful sunlight windows

Identify continuous periods of suitable sunlight by evaluating solar radiation, cloud cover, visibility and activity-specific requirements.

### Site exposure profile

Collect the following inputs for each activity spot:

- Geographic coordinates from a confirmed map pin or device location, local timezone, space type and approximate floor/height where relevant.
- Open-sky direction(s), preferably compass bearings in degrees clockwise from true north (N=0, E=90, S=180, W=270). Support cardinal choices and multiple openings. Normalize magnetic headings when appropriate; ask for confirmation when sensor data is unavailable or unreliable.
- One or more photos taken from the actual activity spot toward the sky and surrounding horizon. Guide optional panorama or additional views to cover the sun's possible paths. Record each view's confirmed heading and, where available, camera pitch, roll and field of view.
- Nearby buildings, walls, trees, parapets, roofs, awnings, overhangs and observed sun/shade times. Collect approximate dimensions or obstruction angles only when needed.

Use a supported multimodal Gemini model to identify visible sky and obstacles and return validated structured observations. With calibrated heading and camera geometry, project observations into azimuth/elevation visibility sectors. Represent low obstructions and overhead shade separately or use a two-dimensional angular sky mask. Support a manually entered horizon profile and open sectors as a fallback.

A single ordinary photograph cannot establish exact compass orientation, distance, height, depth or unobserved sky. Mark uncovered or ambiguous sectors as unknown; ask users to confirm or correct estimates. Avoid inventing measurements. Save the confirmed profile with input provenance and uncertainty.

### Solar position and site-specific irradiance

1. Use Astral or an equivalent verified library to calculate timezone-aware solar elevation and azimuth for the location and forecast dates. Work internally in a consistent north-clockwise convention.
2. Sample the solar path within each weather interval to determine when the sun is above the horizon, passes through a visible sky sector, and is clear of obstructions and overhangs.
3. Combine geometric exposure with the forecast direct normal irradiance (DNI), diffuse irradiance (DHI), sunshine duration, fog/cloud observations and relevant activity constraints. For direct radiation on a surface, project DNI using its incidence angle and apply visibility. Estimate diffuse radiation using available visible-sky information; shaded locations can still receive diffuse light.
4. Respect Open-Meteo's interval semantics. Its hourly sunshine duration is an accumulated duration for the preceding hour; hourly radiation values are averages for that interval. Bound the overlap of forecast sunshine duration and geometric exposure by the shorter of those durations. Estimate a central overlap only under documented assumptions. Avoid double-discounting cloud effects already reflected in the irradiance forecast.
5. Aggregate expected direct sunshine duration, possible continuous sunlight windows, estimated irradiance and hourly suitability for the selected space. For unknown sky sectors, propagate plausible blocked/open bounds rather than assuming all are clear. Distinguish geometric time resolution from weather forecast resolution.
6. Recalculate for each forecast update and when the user updates their exposure profile; reuse profile data for routine checks.

References: [Open-Meteo Weather API](https://open-meteo.com/en/docs), [Astral solar position](https://astral.readthedocs.io/en/latest/package.html).

### Sunlight intensity

Create a transparent, explainable classification:

- Very low
- Low
- Moderate
- Strong
- Very strong

### Sunlight score

Develop an explainable 0–100 suitability score for each hour and day.

Document the formula, weighting and assumptions. Treat the score as a heuristic suitability indicator.

### Forecast uncertainty

Account for forecast age, forecast horizon, changing conditions and missing data.

Avoid unsupported accuracy claims, exact predictions beyond the available data resolution and fabricated confidence percentages. Show forecast age, exposure-profile completeness, key assumptions and estimated ranges where meaningful. Separate weather uncertainty from uncertain shading or compass geometry.

Accept optional user observations of direct sunlight start/end times and shaded periods to refine the profile with their confirmation. Evaluate predicted durations and window start/end errors against held-out observations and compare with a weather-only baseline. Test open rooftop, east/west-facing balconies, obstructed horizon, roof overhang, partial photo coverage, wrap-around bearings, night, missing data and changed forecast/profile cases.

## Activity evaluation engine

Different activities should have different environmental requirements.

| Activity | Relevant conditions |
|---|---|
| Laundry | Solar radiation, humidity, wind, fabric, rain |
| Sitting in sunlight | Temperature, wind, sunlight, AQI |
| Gardening | Direct sunlight requirements, plant type, temperature |
| Outdoor exercise | Temperature, visibility, AQI, rain |
| Drying food | Sunshine duration, humidity, precipitation |
| Picnic | Continuous sunshine, temperature, wind |
| General household activities | Sunlight duration and intensity |

Implement modular activity evaluators that can be extended easily.

Use conservative language for health-related and food-related activities. Provide environmental suitability estimates without guaranteeing health or food safety.
