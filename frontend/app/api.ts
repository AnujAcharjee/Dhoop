const BASE = process.env.NEXT_PUBLIC_DHOOP_API || "http://localhost:8000";

export type Sector = {
  heading: number;
  width: number;
  min_elevation: number;
  max_elevation: number;
};
export type PhotoGeometry = {
  heading: number;
  pitch: number;
  fov: number;
  sensor_confirmed: boolean;
};
export type Profile = {
  name: string;
  latitude: number;
  longitude: number;
  timezone: string;
  kind: "balcony" | "rooftop" | "terrace" | "courtyard" | "room";
  sectors: Sector[];
  complete: boolean;
  source: "manual" | "photo-assisted" | "observed";
  notes: string;
  floor_height_m?: number | null;
  photo_heading?: number | null;
  photo_pitch?: number | null;
  photo_fov?: number | null;
  facing_heading?: number | null;
  photo_views?: PhotoGeometry[];
};
export type Space = { id: string; version: number; profile: Profile };
export type Hour = {
  start: string;
  end: string;
  azimuth: number;
  elevation: number;
  direct_seconds: number;
  lower_seconds: number;
  upper_seconds: number;
  direct_wm2: number;
  diffuse_wm2: number | null;
  score: number;
  intensity: string;
  geometry: string;
  weather: {
    temperature: number;
    humidity: number;
    precipitation_probability: number;
    cloud_cover: number;
    visibility: number;
    wind: number;
    aqi: number | null;
  };
};
export type Day = {
  date: string;
  sunshine_hours: number;
  lower_hours: number;
  upper_hours: number;
  max_score: number;
  sunrise: string | null;
  sunset: string | null;
  daylight_hours: number | null;
};
export type DirectSunWindow = {
  start: string;
  end: string;
  confirmed: boolean;
  weather_sun: boolean;
  expected_seconds: number;
  lower_seconds: number;
  upper_seconds: number;
  azimuth: number;
  elevation: number;
};
export type SunExplanation = {
  code: "confirmed" | "cloudy" | "uncertain" | "blocked" | "solar_miss";
  message: string;
};
export type Forecast = {
  space: Space;
  source: string;
  retrieved_at: string;
  hours: Hour[];
  days: Day[];
  sun_windows?: DirectSunWindow[];
  reference_windows?: DirectSunWindow[];
  sun_explanations?: Record<string, SunExplanation>;
};
export type Window = {
  start: string;
  end: string;
  sunshine_hours: number;
  lower_hours: number;
  upper_hours: number;
  score: number;
  reason: string;
};
export type Requirements = {
  activity: string;
  duration_hours: number;
  minimum_sun_hours: number;
  earliest_hour: number;
  latest_hour: number;
  deadline: string | null;
  not_before: string | null;
  minimum_intensity: number;
  max_rain_probability: number;
  repeat_daily: boolean;
};
export type Task = {
  id: string;
  space_id: string;
  message: string;
  status: string;
  recommendation: Window | null;
  reason?: string;
  agent_explanation?: string;
  engine: string;
  requirements: Requirements;
  evaluated_at?: string;
  next_check: string | null;
};
export type History = {
  id: string;
  status: string;
  reason: string;
  at: string;
  steps: string[];
};
export type Photo = {
  description: string;
  obstacles: string[];
  visible_sky: string;
  questions: string[];
  suggested_sectors: Sector[];
  views?: { view: number; description: string }[];
};

let redirectingToSignIn = false;

export async function startCognitoSignIn(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const domain = process.env.NEXT_PUBLIC_COGNITO_DOMAIN;
  const client = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
  if (!domain || !client) return false;
  if (redirectingToSignIn) return true;
  redirectingToSignIn = true;
  const verifier = Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  const state = crypto.randomUUID();
  sessionStorage.setItem("dhoop_pkce", verifier);
  sessionStorage.setItem("dhoop_oauth_state", state);
  const challenge = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    ),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const params = new URLSearchParams({
    client_id: client,
    response_type: "code",
    scope: "openid email profile aws.cognito.signin.user.admin",
    redirect_uri: window.location.origin,
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
  });
  window.location.assign(`${domain}/oauth2/authorize?${params}`);
  return true;
}

export async function request<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const headers = new Headers(options?.headers);
  if (!(options?.body instanceof FormData) && options?.body)
    headers.set("Content-Type", "application/json");
  const token =
    typeof window !== "undefined"
      ? sessionStorage.getItem("dhoop_access_token")
      : null;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined") {
      sessionStorage.removeItem("dhoop_access_token");
      const params = new URLSearchParams(window.location.search);
      if (!params.has("code") && !params.has("error")) {
        void startCognitoSignIn();
      }
    }
    const error = await response.json().catch(() => ({}));
    throw new Error(
      typeof error.detail === "string"
        ? error.detail
        : `Request failed (${response.status})`,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const clock = (stamp: string, timezone = "Asia/Kolkata") =>
  new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(stamp));
export const dateLabel = (date: string) =>
  new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
