"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudSun,
  Compass,
  Droplets,
  Home,
  ListTodo,
  MapPin,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  Wind,
  X,
} from "lucide-react";
import {
  clock,
  dateLabel,
  request,
  type Forecast,
  type History,
  type Hour,
  type Photo,
  type Profile,
  type Requirements,
  type Space,
  type Task,
} from "./api";

const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const navigation = [
  { id: "today", icon: Home, en: "Today", hi: "आज" },
  { id: "forecast", icon: CloudSun, en: "Forecast", hi: "पूर्वानुमान" },
  { id: "tasks", icon: ListTodo, en: "My tasks", hi: "मेरे काम" },
  { id: "settings", icon: Settings, en: "Settings", hi: "सेटिंग्स" },
];
const suggestions = [
  "Find time to dry my blankets",
  "When can I sit in the sun?",
  "Find 2 hours of sun for my plants",
];
const blankProfile: Profile = {
  name: "My balcony",
  latitude: 22.5726,
  longitude: 88.3639,
  timezone: "Asia/Kolkata",
  kind: "balcony",
  sectors: [{ heading: 135, width: 180, min_elevation: 0, max_elevation: 90 }],
  complete: false,
  source: "manual",
  notes: "",
};

function statusLabel(status: string) {
  return status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");
}
function duration(value: number) {
  const minutes = Math.round(value * 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
function localDate(stamp: string, timezone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone,
  }).format(new Date(stamp));
}

function SpaceEditor({
  space,
  onSave,
  onClose,
}: {
  space?: Space;
  onSave: (profile: Profile) => Promise<void>;
  onClose: () => void;
}) {
  const [profile, setProfile] = useState<Profile>(
    () =>
      space?.profile || { ...blankProfile, sectors: [...blankProfile.sectors] },
  );
  const sector = profile.sectors[0] || blankProfile.sectors[0];
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [calibrated, setCalibrated] = useState(false),
    [pitch, setPitch] = useState(0),
    [fov, setFov] = useState(65);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function updateSector(values: Partial<typeof sector>) {
    setProfile((p) => ({
      ...p,
      sectors: [{ ...sector, ...values }, ...p.sectors.slice(1)],
    }));
  }
  async function analyze() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("image", file);
      body.append("heading", String(sector.heading));
      body.append("consent", String(consent));
      if (calibrated) {
        body.append("pitch", String(pitch));
        body.append("fov", String(fov));
      }
      const result = await request<Photo>("/exposure/analyze", {
        method: "POST",
        body,
      });
      setPhoto(result);
      setProfile((p) => ({
        ...p,
        source: "photo-assisted",
        notes: [result.description, result.visible_sky, ...result.obstacles]
          .join(". ")
          .slice(0, 1000),
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(profile);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function locate() {
    navigator.geolocation?.getCurrentPosition(
      (pos) =>
        setProfile((p) => ({
          ...p,
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })),
      () => setError("Location unavailable. Enter your coordinates manually."),
    );
  }
  return (
    <div className="overlay" onClick={onClose}>
      <section
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-label="Space exposure profile"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">YOUR SUNLIGHT SPACE</p>
            <h2>{space ? "Edit your space" : "Where do you enjoy the sun?"}</h2>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={21} />
          </button>
        </div>
        <form onSubmit={save} className="editor-form">
          <label>
            Space name
            <input
              required
              value={profile.name}
              onChange={(e) =>
                setProfile((p) => ({ ...p, name: e.target.value }))
              }
            />
          </label>
          <div className="form-grid">
            <label>
              Space type
              <select
                value={profile.kind}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    kind: e.target.value as Profile["kind"],
                  }))
                }
              >
                <option value="balcony">Balcony</option>
                <option value="rooftop">Rooftop</option>
                <option value="terrace">Terrace</option>
                <option value="courtyard">Courtyard</option>
              </select>
            </label>
            <label>
              Timezone
              <input
                value={profile.timezone}
                required
                onChange={(e) =>
                  setProfile((p) => ({ ...p, timezone: e.target.value }))
                }
              />
            </label>
          </div>
          <div className="section-label">
            <span>Location</span>
            <button type="button" className="text-button" onClick={locate}>
              <MapPin size={15} /> Use my location
            </button>
          </div>
          <div className="form-grid">
            <label>
              Latitude
              <input
                type="number"
                min="-90"
                max="90"
                step="any"
                required
                value={profile.latitude}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    latitude: Number(e.target.value),
                  }))
                }
              />
            </label>
            <label>
              Longitude
              <input
                type="number"
                min="-180"
                max="180"
                step="any"
                required
                value={profile.longitude}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    longitude: Number(e.target.value),
                  }))
                }
              />
            </label>
          </div>
          <div className="section-label">
            <span>
              <Compass size={17} /> Which way is the sky open?
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() =>
                updateSector({
                  width: 360,
                  min_elevation: 0,
                  max_elevation: 90,
                })
              }
            >
              Open rooftop
            </button>
          </div>
          <div className="compass">
            <div className="compass-ring">
              <span className="c-n">N</span>
              <span className="c-e">E</span>
              <span className="c-s">S</span>
              <span className="c-w">W</span>
              <div
                className="compass-arrow"
                style={{ transform: `rotate(${sector.heading}deg)` }}
              >
                ↑
              </div>
            </div>
            <div className="direction-options">
              {directions.map((d, i) => (
                <button
                  type="button"
                  key={d}
                  className={sector.heading === i * 45 ? "selected" : ""}
                  onClick={() => updateSector({ heading: i * 45 })}
                >
                  {d}
                </button>
              ))}
              <label>
                Open sky width · {sector.width}°
                <input
                  type="range"
                  min="15"
                  max="360"
                  step="15"
                  value={sector.width}
                  onChange={(e) =>
                    updateSector({ width: Number(e.target.value) })
                  }
                />
              </label>
            </div>
          </div>
          <div className="form-grid">
            <label>
              Minimum sun elevation (obstacles)
              <input
                type="number"
                min="0"
                max="89"
                value={sector.min_elevation}
                onChange={(e) =>
                  updateSector({ min_elevation: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Maximum elevation (overhang)
              <input
                type="number"
                min="1"
                max="90"
                value={sector.max_elevation}
                onChange={(e) =>
                  updateSector({ max_elevation: Number(e.target.value) })
                }
              />
            </label>
          </div>
          <div className="section-label">
            <span>{profile.sectors.length} visible-sky sector(s)</span>
            <button
              type="button"
              className="text-button"
              onClick={() =>
                setProfile((p) => ({
                  ...p,
                  sectors: [
                    ...p.sectors,
                    {
                      heading: 0,
                      width: 45,
                      min_elevation: 0,
                      max_elevation: 90,
                    },
                  ],
                }))
              }
            >
              Add another sector
            </button>
          </div>
          {profile.sectors.slice(1).map((entry, i) => (
            <div className="form-grid" key={i}>
              <label>
                Sector {i + 2}: direction
                <input
                  type="number"
                  min="0"
                  max="359.99"
                  value={entry.heading}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      sectors: p.sectors.map((x, j) =>
                        j === i + 1
                          ? { ...x, heading: Number(e.target.value) }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <label>
                Width (°)
                <input
                  type="number"
                  min="1"
                  max="360"
                  value={entry.width}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      sectors: p.sectors.map((x, j) =>
                        j === i + 1
                          ? { ...x, width: Number(e.target.value) }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <label>
                Min elevation
                <input
                  type="number"
                  min="0"
                  max="89"
                  value={entry.min_elevation}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      sectors: p.sectors.map((x, j) =>
                        j === i + 1
                          ? { ...x, min_elevation: Number(e.target.value) }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <label>
                Max elevation
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={entry.max_elevation}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      sectors: p.sectors.map((x, j) =>
                        j === i + 1
                          ? { ...x, max_elevation: Number(e.target.value) }
                          : x,
                      ),
                    }))
                  }
                />
              </label>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setProfile((p) => ({
                    ...p,
                    sectors: p.sectors.filter((_, j) => j !== i + 1),
                  }))
                }
              >
                Remove sector
              </button>
            </div>
          ))}
          <label className="check-label">
            <input
              type="checkbox"
              checked={profile.complete}
              onChange={(e) =>
                setProfile((p) => ({ ...p, complete: e.target.checked }))
              }
            />{" "}
            Confirm that sky outside these open sectors is blocked.
          </label>
          <div className="photo-box">
            <Camera size={25} />
            <div>
              <strong>Analyze a photo of your space</strong>
              <p>
                Optional. Capture the horizon and overhead cover from where you
                plan to use sunlight.
              </p>
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
            <label className="check-label">
              <input
                type="checkbox"
                checked={calibrated}
                onChange={(e) => setCalibrated(e.target.checked)}
              />{" "}
              I can confirm the camera heading, tilt and approximate field of
              view (level roll).
            </label>
            {calibrated && (
              <div className="form-grid">
                <label>
                  Camera tilt (°)
                  <input
                    type="number"
                    min="-80"
                    max="80"
                    value={pitch}
                    onChange={(e) => setPitch(Number(e.target.value))}
                  />
                </label>
                <label>
                  Horizontal view angle (°)
                  <input
                    type="number"
                    min="20"
                    max="120"
                    value={fov}
                    onChange={(e) => setFov(Number(e.target.value))}
                  />
                </label>
              </div>
            )}
            <label className="check-label">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />{" "}
              I agree to send the image to Gemini for analysis.
            </label>
            <button
              type="button"
              className="secondary"
              disabled={!file || !consent || busy}
              onClick={analyze}
            >
              Analyze photo
            </button>
            {photo && (
              <div className="photo-result">
                <strong>Review these observations</strong>
                <p>{photo.description}</p>
                <p>{photo.visible_sky}</p>
                {photo.questions.map((q) => (
                  <p key={q}>{q}</p>
                ))}
                {photo.suggested_sectors.length > 0 && (
                  <>
                    <p>
                      {photo.suggested_sectors.length} approximate visible-sky
                      sectors. Review before applying; uncovered sky stays
                      uncertain.
                    </p>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        setProfile((p) => ({
                          ...p,
                          sectors: photo.suggested_sectors,
                          complete: false,
                          source: "photo-assisted",
                        }))
                      }
                    >
                      Apply visible-sky estimates
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <label>
            Obstruction notes
            <textarea
              rows={3}
              value={profile.notes}
              onChange={(e) =>
                setProfile((p) => ({ ...p, notes: e.target.value }))
              }
              placeholder="Neighboring building, trees, awning…"
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Working…" : "Save my space"}
            <ArrowRight size={18} />
          </button>
        </form>
      </section>
    </div>
  );
}

function SunPath({
  hours,
  selected,
  onSelect,
  timezone,
}: {
  hours: Hour[];
  selected: number;
  onSelect: (index: number) => void;
  timezone: string;
}) {
  const daylight = hours.filter((hour) => hour.elevation > 0);
  if (!daylight.length)
    return <div className="sun-empty">No daylight hours available</div>;
  const current = hours[selected] || daylight[Math.floor(daylight.length / 2)];
  const first = new Date(daylight[0].start).getTime();
  const last = new Date(daylight[daylight.length - 1].end).getTime();
  const xFor = (h: Hour) =>
    36 +
    448 *
      Math.max(
        0,
        Math.min(
          1,
          (new Date(h.start).getTime() + 1800000 - first) /
            Math.max(1, last - first),
        ),
      );
  const yFor = (h: Hour) => 202 - (Math.max(0, h.elevation) / 90) * 183;
  const path = `M36 202 ${daylight.map((h) => `L${xFor(h)} ${yFor(h)}`).join(" ")} L484 202`;
  return (
    <div className="sunpath">
      <svg
        viewBox="0 0 520 238"
        role="img"
        aria-label="Calculated sun elevation across the day"
      >
        <defs>
          <linearGradient id="arcFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#f1b13c" stopOpacity=".24" />
            <stop offset="100%" stopColor="#f1b13c" stopOpacity=".015" />
          </linearGradient>
          <radialGradient id="sunFill">
            <stop stopColor="#fff4a4" />
            <stop offset="1" stopColor="#eda928" />
          </radialGradient>
        </defs>
        <path d={path + " Z"} fill="url(#arcFill)" />
        <path
          d={path}
          fill="none"
          stroke="#cc9d43"
          strokeWidth="2"
          strokeDasharray="5 6"
        />
        <line x1="36" y1="202" x2="484" y2="202" stroke="#d9c8a3" />
        {daylight.map((h) => (
          <circle
            key={h.start}
            cx={xFor(h)}
            cy={yFor(h)}
            r={h.direct_seconds > 900 ? 4 : 2.5}
            fill={h.direct_seconds > 900 ? "#e5a328" : "#c3bcad"}
            opacity=".85"
          />
        ))}
        <circle
          cx={xFor(current)}
          cy={yFor(current)}
          r="31"
          fill="#f4b637"
          opacity=".12"
        />
        <circle
          cx={xFor(current)}
          cy={yFor(current)}
          r="23"
          fill="url(#sunFill)"
          stroke="#e9ac2c"
          strokeWidth="1"
        />
        <text x="36" y="225" fontSize="10" fill="#827759">
          {clock(daylight[0].start, timezone)}
        </text>
        <text x="484" y="225" textAnchor="end" fontSize="10" fill="#827759">
          {clock(daylight[daylight.length - 1].end, timezone)}
        </text>
      </svg>
      <div className="arc-controls">
        <span>
          {clock(current.start, timezone)} · {current.elevation.toFixed(0)}°
          elevation
        </span>
        <button
          className="icon-button"
          aria-label="Previous hour"
          onClick={() => onSelect(Math.max(0, selected - 1))}
        >
          <ChevronLeft size={17} />
        </button>
        <button
          className="icon-button"
          aria-label="Next hour"
          onClick={() => onSelect(Math.min(hours.length - 1, selected + 1))}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}

function HourChart({
  hours,
  selected,
  onSelect,
  timezone,
}: {
  hours: Hour[];
  selected: number;
  onSelect: (i: number) => void;
  timezone: string;
}) {
  return (
    <div className="hour-chart">
      {hours.map((hour, i) => (
        <button
          key={hour.start}
          type="button"
          title={`${clock(hour.start, timezone)}: ${Math.round(hour.direct_seconds / 60)} min expected direct sun`}
          aria-label={`${clock(hour.start, timezone)}, ${Math.round(hour.direct_seconds / 60)} minutes sun`}
          className={selected === i ? "hour selected" : "hour"}
          onClick={() => onSelect(i)}
        >
          <div className="hour-bar">
            <i
              style={{ height: `${Math.max(2, hour.direct_seconds / 36)}%` }}
            />
          </div>
          <span>
            {i % 3 === 0
              ? new Date(hour.start).toLocaleTimeString("en-IN", {
                  hour: "numeric",
                  hour12: false,
                  timeZone: timezone,
                })
              : "·"}
          </span>
        </button>
      ))}
    </div>
  );
}

function SignIn() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    setSignedIn(Boolean(sessionStorage.getItem("dhoop_access_token")));
  }, []);
  const domain = process.env.NEXT_PUBLIC_COGNITO_DOMAIN;
  const client = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
  if (!domain || !client) return null;
  async function signIn() {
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
      client_id: client!,
      response_type: "code",
      scope: "openid email profile aws.cognito.signin.user.admin",
      redirect_uri: window.location.origin,
      code_challenge_method: "S256",
      code_challenge: challenge,
      state,
    });
    window.location.assign(`${domain}/oauth2/authorize?${params}`);
  }
  return (
    <button
      className="secondary"
      onClick={() => {
        if (sessionStorage.getItem("dhoop_access_token")) {
          sessionStorage.removeItem("dhoop_access_token");
          setSignedIn(false);
          const params = new URLSearchParams({
            client_id: client,
            logout_uri: window.location.origin,
          });
          window.location.assign(`${domain}/logout?${params}`);
        } else void signIn();
      }}
    >
      {signedIn ? "Sign out" : "Sign in"}
    </button>
  );
}

function TaskEditor({
  task,
  onSave,
  onClose,
}: {
  task: Task;
  onSave: (requirements: Requirements) => Promise<void>;
  onClose: () => void;
}) {
  const [requirements, setRequirements] = useState({ ...task.requirements });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(requirements);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="overlay" onClick={onClose}>
      <section
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-label="Activity requirements"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">YOUR ACTIVITY</p>
            <h2>Adjust requirements</h2>
            <p>{task.message}</p>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <form className="editor-form" onSubmit={save}>
          <div className="form-grid">
            <label>
              Activity duration (hours)
              <input
                type="number"
                min="0.5"
                max="12"
                step="0.5"
                value={requirements.duration_hours}
                onChange={(e) =>
                  setRequirements((p) => ({
                    ...p,
                    duration_hours: Number(e.target.value),
                  }))
                }
              />
            </label>
            <label>
              Minimum direct sun (hours)
              <input
                type="number"
                min="0"
                max="12"
                step="0.5"
                value={requirements.minimum_sun_hours}
                onChange={(e) =>
                  setRequirements((p) => ({
                    ...p,
                    minimum_sun_hours: Number(e.target.value),
                  }))
                }
              />
            </label>
          </div>
          <div className="form-grid">
            <label>
              Earliest hour (24h)
              <input
                type="number"
                min="0"
                max="23"
                value={requirements.earliest_hour}
                onChange={(e) =>
                  setRequirements((p) => ({
                    ...p,
                    earliest_hour: Number(e.target.value),
                  }))
                }
              />
            </label>
            <label>
              Latest hour (24h)
              <input
                type="number"
                min="1"
                max="24"
                value={requirements.latest_hour}
                onChange={(e) =>
                  setRequirements((p) => ({
                    ...p,
                    latest_hour: Number(e.target.value),
                  }))
                }
              />
            </label>
          </div>
          <label>
            Deadline date
            <input
              type="date"
              value={requirements.deadline?.slice(0, 10) || ""}
              onChange={(e) =>
                setRequirements((p) => ({
                  ...p,
                  deadline: e.target.value
                    ? `${e.target.value}T23:59:59`
                    : null,
                }))
              }
            />
          </label>
          <label>
            Maximum rain probability (%)
            <input
              type="number"
              min="0"
              max="100"
              value={requirements.max_rain_probability}
              onChange={(e) =>
                setRequirements((p) => ({
                  ...p,
                  max_rain_probability: Number(e.target.value),
                }))
              }
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={requirements.repeat_daily}
              onChange={(e) =>
                setRequirements((p) => ({
                  ...p,
                  repeat_daily: e.target.checked,
                }))
              }
            />{" "}
            Repeat daily
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy} type="submit">
            {busy ? "Saving…" : "Save and re-evaluate"}
            <ArrowRight size={17} />
          </button>
        </form>
      </section>
    </div>
  );
}

export default function Dhoop() {
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]),
    [spaceId, setSpaceId] = useState("");
  const [forecast, setForecast] = useState<Forecast | null>(null),
    [tasks, setTasks] = useState<Task[]>([]),
    [history, setHistory] = useState<History[]>([]);
  const [tab, setTab] = useState("today"),
    [dayIndex, setDayIndex] = useState(0),
    [hourIndex, setHourIndex] = useState(11);
  const [editor, setEditor] = useState(false),
    [editing, setEditing] = useState<Space | undefined>();
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [language, setLanguage] = useState<"en" | "hi">("en"),
    [sample, setSample] = useState(false);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [notifications, setNotifications] = useState<
      { id: string; message: string; at: string }[]
    >([]),
    [showNotifications, setShowNotifications] = useState(false),
    [activeHistory, setActiveHistory] = useState("");
  const space = spaces.find((s) => s.id === spaceId),
    timezone = space?.profile.timezone || "Asia/Kolkata";
  const refresh = useCallback(async () => {
    setError("");
    try {
      const [available, taskList, health, notices] = await Promise.all([
        request<Space[]>("/spaces"),
        request<Task[]>("/tasks"),
        request<{ weather: string }>("/health"),
        request<typeof notifications>("/notifications"),
      ]);
      setSpaces(available);
      setTasks(taskList);
      setSample(health.weather === "sample");
      setNotifications(notices);
      setSpaceId((current) =>
        available.some((s) => s.id === current)
          ? current
          : available[0]?.id || "",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  const loadForecast = useCallback(async (id: string) => {
    if (!id) {
      setForecast(null);
      return;
    }
    try {
      const result = await request<Forecast>(`/spaces/${id}/forecast`);
      setForecast(result);
      setDayIndex(0);
      setHourIndex(11);
    } catch (e) {
      setForecast(null);
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    async function initialize() {
      const url = new URL(window.location.href),
        code = url.searchParams.get("code"),
        state = url.searchParams.get("state");
      const domain = process.env.NEXT_PUBLIC_COGNITO_DOMAIN,
        client = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
      if (
        code &&
        domain &&
        client &&
        state === sessionStorage.getItem("dhoop_oauth_state")
      ) {
        try {
          const body = new URLSearchParams({
            grant_type: "authorization_code",
            client_id: client,
            code,
            redirect_uri: window.location.origin,
            code_verifier: sessionStorage.getItem("dhoop_pkce") || "",
          });
          const res = await fetch(`${domain}/oauth2/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body,
          });
          if (!res.ok) throw new Error("Sign-in failed");
          const data = await res.json();
          sessionStorage.setItem("dhoop_access_token", data.access_token);
          sessionStorage.removeItem("dhoop_pkce");
          sessionStorage.removeItem("dhoop_oauth_state");
          window.location.replace(window.location.pathname);
          return;
        } catch (e) {
          setError((e as Error).message);
        }
      }
      await refresh();
      try {
        const p = await request<{
          language: "en" | "hi";
          email_enabled: boolean;
        }>("/preferences");
        setLanguage(p.language);
        setEmailEnabled(p.email_enabled);
      } catch {}
    }
    void initialize();
    const timer = setInterval(() => void refresh(), 60000);
    return () => clearInterval(timer);
  }, [refresh]);
  useEffect(() => {
    void loadForecast(spaceId);
  }, [spaceId, loadForecast]);
  const selectedDay = forecast?.days[dayIndex],
    hours =
      forecast?.hours.filter(
        (h) => localDate(h.start, timezone) === selectedDay?.date,
      ) || [],
    current = hours[Math.min(hourIndex, hours.length - 1)];
  const bestHours = hours
    .filter((h) => h.direct_seconds >= 900)
    .sort((a, b) => b.direct_wm2 - a.direct_wm2);
  const active = tasks.filter(
    (t) => !["COMPLETED", "CANCELLED", "EXPIRED"].includes(t.status),
  );
  const t = (en: string, hi: string) => (language === "hi" ? hi : en);
  const openEditor = (selected?: Space) => {
    setEditing(selected);
    setEditor(true);
  };
  async function saveSpace(profile: Profile) {
    const saved = await request<Space>(
      editing ? `/spaces/${editing.id}` : "/spaces",
      { method: editing ? "PUT" : "POST", body: JSON.stringify(profile) },
    );
    setEditor(false);
    await refresh();
    setSpaceId(saved.id);
    await loadForecast(saved.id);
  }
  async function demoSpace() {
    setBusy(true);
    try {
      const saved = await request<Space>("/spaces", {
        method: "POST",
        body: JSON.stringify({
          ...blankProfile,
          name: "Kolkata — rooftop",
          kind: "rooftop",
          sectors: [
            { heading: 0, width: 360, min_elevation: 0, max_elevation: 90 },
          ],
          complete: true,
        }),
      });
      await refresh();
      setSpaceId(saved.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!spaceId || !message.trim()) return;
    setBusy(true);
    setError("");
    try {
      await request<Task>("/tasks", {
        method: "POST",
        body: JSON.stringify({ space_id: spaceId, message: message.trim() }),
      });
      setMessage("");
      await refresh();
      setTab("tasks");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function updateTask(id: string, status: string) {
    try {
      await request(`/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function inspectTask(id: string) {
    setActiveHistory(id);
    try {
      setHistory(await request<History[]>(`/tasks/${id}/history`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function advance() {
    setBusy(true);
    try {
      await request("/demo/advance", { method: "POST" });
      await refresh();
      await loadForecast(spaceId);
      if (activeHistory) await inspectTask(activeHistory);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changeLanguage(value: "en" | "hi") {
    setLanguage(value);
    try {
      await request("/preferences", {
        method: "PUT",
        body: JSON.stringify({ language: value, email_enabled: emailEnabled }),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function changeEmail(value: boolean) {
    try {
      await request("/preferences", {
        method: "PUT",
        body: JSON.stringify({ language, email_enabled: value }),
      });
      setEmailEnabled(value);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const taskCard = (task: Task) => (
    <article className="task-card" key={task.id}>
      <div className="task-icon">
        <ListTodo size={20} />
      </div>
      <div className="task-copy">
        <div className="task-heading">
          <strong>{task.message}</strong>
          <span className={`task-state ${task.status.toLowerCase()}`}>
            {statusLabel(task.status)}
          </span>
        </div>
        <p>
          {task.recommendation
            ? `${dateLabel(localDate(task.recommendation.start, spaces.find((s) => s.id === task.space_id)?.profile.timezone || timezone))}, ${clock(task.recommendation.start, spaces.find((s) => s.id === task.space_id)?.profile.timezone || timezone)} – ${clock(task.recommendation.end, spaces.find((s) => s.id === task.space_id)?.profile.timezone || timezone)}`
            : task.reason || "Waiting for the first evaluation"}
        </p>
        {task.recommendation && (
          <small>
            {duration(task.recommendation.sunshine_hours)} expected direct
            sunlight · {task.recommendation.reason}
          </small>
        )}
        {task.agent_explanation && <p>{task.agent_explanation}</p>}
        <div className="task-actions">
          <button onClick={() => void inspectTask(task.id)}>
            Activity log <ArrowUpRight size={13} />
          </button>
          {!["COMPLETED", "CANCELLED", "EXPIRED"].includes(task.status) && (
            <>
              <button onClick={() => setEditingTask(task)}>
                Adjust requirements
              </button>
              <button onClick={() => void updateTask(task.id, "IN_PROGRESS")}>
                Start activity
              </button>
              <button onClick={() => void updateTask(task.id, "COMPLETED")}>
                Mark complete
              </button>
              <button onClick={() => void updateTask(task.id, "POSTPONED")}>
                Postpone
              </button>
              <button onClick={() => void updateTask(task.id, "CANCELLED")}>
                Cancel
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">
            <Sun size={27} strokeWidth={1.8} />
          </span>
          <span>
            dhoop<span className="brand-dot">.</span>
          </span>
        </a>
        <p className="brand-caption">A little more sunshine</p>
        <nav>
          {navigation.map(({ id, icon: Icon, en, hi }) => (
            <button
              key={id}
              className={tab === id ? "nav-item active" : "nav-item"}
              onClick={() => setTab(id)}
            >
              <Icon size={20} />
              <span>{t(en, hi)}</span>
              {tab === id && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="note">
            <span className="note-sun">☀</span>
            <p>Make the most of the light you have.</p>
          </div>
          <button className="nav-item" onClick={() => openEditor()}>
            <Plus size={19} /> {t("Add a space", "जगह जोड़ें")}
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <a href="/" className="mobile-brand">
            <Sun size={25} /> dhoop.
          </a>
          <div className="space-picker">
            <MapPin size={18} />
            <select
              aria-label="Selected space"
              value={spaceId}
              onChange={(e) => setSpaceId(e.target.value)}
            >
              <option value="" disabled>
                Select a space
              </option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.profile.name}
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </div>
          <div className="top-actions">
            {sample && <span className="sample-label">Sample weather</span>}
            <button
              className="icon-button"
              aria-label="Refresh"
              onClick={() => {
                void refresh();
                void loadForecast(spaceId);
              }}
            >
              <RefreshCw size={18} />
            </button>
            <button
              className="icon-button bell"
              aria-label="Notifications"
              onClick={() => setShowNotifications(!showNotifications)}
            >
              <Bell size={19} />
              {notifications.length > 0 && <i />}
            </button>
            <SignIn />
          </div>
        </header>
        {showNotifications && (
          <section className="notice-panel">
            <div className="section-label">
              {t("Notifications", "सूचनाएँ")}
              <button
                className="icon-button"
                onClick={() => setShowNotifications(false)}
                aria-label="Close notifications"
              >
                <X size={17} />
              </button>
            </div>
            {notifications.length ? (
              notifications
                .slice()
                .reverse()
                .map((n) => (
                  <p key={n.id}>
                    <small>{clock(n.at, timezone)}</small>
                    {n.message}
                  </p>
                ))
            ) : (
              <p>No notifications yet.</p>
            )}
          </section>
        )}
        {error && (
          <div className="error-banner" role="alert">
            {error}
            <button
              className="icon-button"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <X size={18} />
            </button>
          </div>
        )}
        {loading ? (
          <div className="empty-state">Loading your sunlight…</div>
        ) : !space ? (
          <section className="welcome">
            <div className="welcome-art">
              <div className="welcome-sun" />
              <span>☀</span>
            </div>
            <p className="eyebrow">MAKE THE MOST OF WINTER</p>
            <h1>
              Find the sun,
              <br />
              right where you live.
            </h1>
            <p>
              Discover when your balcony, terrace or rooftop will receive
              sunlight, and let Dhoop find the best time for everyday
              activities.
            </p>
            <button className="primary" onClick={() => openEditor()}>
              Set up my space <ArrowRight size={19} />
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void demoSpace()}
            >
              Explore a Kolkata rooftop
            </button>
          </section>
        ) : (
          <div className="content">
            {(tab === "today" || tab === "forecast") && (
              <>
                <div className="page-heading">
                  <div>
                    <p className="eyebrow">
                      {tab === "today"
                        ? t("YOUR DAILY SUNLIGHT", "आपकी दैनिक धूप")
                        : t("LOOK AHEAD", "आगे देखें")}
                    </p>
                    <h1>
                      {tab === "today"
                        ? t("Good morning, sunshine.", "सुप्रभात, धूप।")
                        : t(
                            "Your sunlight forecast",
                            "आपकी धूप का पूर्वानुमान",
                          )}
                    </h1>
                    <p>
                      {selectedDay
                        ? dateLabel(selectedDay.date)
                        : "Calculating your personalized sunlight"}{" "}
                      · {space.profile.name}
                    </p>
                  </div>
                  <button
                    className="secondary"
                    onClick={() => openEditor(space)}
                  >
                    <Compass size={17} /> Edit space
                  </button>
                </div>
                {forecast && selectedDay && current ? (
                  <>
                    <section className="hero-card">
                      <div className="hero-copy">
                        <div className="hero-kicker">
                          <span className="sun-dot" />{" "}
                          {t("Expected direct sunlight", "अनुमानित सीधी धूप")}
                        </div>
                        <div className="hero-number">
                          {selectedDay.sunshine_hours.toFixed(1)}
                          <span>h</span>
                        </div>
                        <p className="hero-range">
                          Estimate range {selectedDay.lower_hours.toFixed(1)}–
                          {selectedDay.upper_hours.toFixed(1)} h
                        </p>
                        {selectedDay.sunrise && selectedDay.sunset && (
                          <p className="hero-range">
                            Sunrise {clock(selectedDay.sunrise, timezone)} ·
                            Sunset {clock(selectedDay.sunset, timezone)}
                          </p>
                        )}
                        <div className="hero-window">
                          <Sun size={19} />
                          <div>
                            <small>Strongest sunlight</small>
                            <strong>
                              {bestHours[0]
                                ? `${clock(bestHours[0].start, timezone)} – ${clock(bestHours[0].end, timezone)}`
                                : "Limited direct sun"}
                            </strong>
                          </div>
                        </div>
                        <p className="hero-description">
                          {space.profile.complete
                            ? "Based on your confirmed sky exposure and weather forecast."
                            : "Some sky directions are uncertain. Confirm your space for a better estimate."}
                        </p>
                      </div>
                      <SunPath
                        hours={hours}
                        selected={hourIndex}
                        onSelect={setHourIndex}
                        timezone={timezone}
                      />
                    </section>
                    <section className="conditions">
                      <div>
                        <Sun size={21} />
                        <span>
                          Intensity<strong>{current.intensity}</strong>
                        </span>
                      </div>
                      <div>
                        <Cloud size={21} />
                        <span>
                          Cloud cover
                          <strong>
                            {Math.round(current.weather.cloud_cover)}%
                          </strong>
                        </span>
                      </div>
                      <div>
                        <Droplets size={21} />
                        <span>
                          Humidity
                          <strong>
                            {Math.round(current.weather.humidity)}%
                          </strong>
                        </span>
                      </div>
                      <div>
                        <Wind size={21} />
                        <span>
                          Wind
                          <strong>
                            {Math.round(current.weather.wind)} km/h
                          </strong>
                        </span>
                      </div>
                    </section>
                    <section className="panel hourly">
                      <div className="panel-heading">
                        <div>
                          <h2>{t("Sunlight by hour", "हर घंटे की धूप")}</h2>
                          <p>Expected direct sunshine at your space</p>
                        </div>
                        <span className="plain-label">
                          {current.direct_wm2.toFixed(0)} W/m² direct ·{" "}
                          {clock(current.start, timezone)}
                        </span>
                      </div>
                      <HourChart
                        hours={hours}
                        selected={hourIndex}
                        onSelect={setHourIndex}
                        timezone={timezone}
                      />
                      <div className="chart-detail">
                        <span>
                          {Math.round(current.direct_seconds / 60)} min direct
                          sun ·{" "}
                          {current.diffuse_wm2 === null
                            ? "Diffuse estimate unavailable"
                            : `${current.diffuse_wm2.toFixed(0)} W/m² diffuse`}
                        </span>
                        <span>{current.geometry} sky exposure</span>
                      </div>
                    </section>
                    <section className="panel week">
                      <div className="panel-heading">
                        <div>
                          <h2>
                            {t("Seven-day outlook", "सात दिन का पूर्वानुमान")}
                          </h2>
                          <p>Choose a day to see your sunlight hours.</p>
                        </div>
                        <button
                          className="text-button"
                          onClick={() => setTab("forecast")}
                        >
                          View forecast <ArrowRight size={16} />
                        </button>
                      </div>
                      <div className="week-grid">
                        {forecast.days.map((day, i) => (
                          <button
                            key={day.date}
                            className={dayIndex === i ? "day selected" : "day"}
                            onClick={() => {
                              setDayIndex(i);
                              setHourIndex(11);
                            }}
                          >
                            <span>
                              {i === 0
                                ? "Today"
                                : dateLabel(day.date).split(",")[0]}
                            </span>
                            <small>{dateLabel(day.date)}</small>
                            {day.sunshine_hours > 4 ? (
                              <Sun size={29} />
                            ) : (
                              <CloudSun size={29} />
                            )}
                            <strong>{day.sunshine_hours.toFixed(1)}h</strong>
                            <i
                              style={{
                                background: `linear-gradient(to right,#e5ac39 ${Math.min((day.sunshine_hours / 9) * 100, 100)}%,#eee7d6 0)`,
                              }}
                            />
                          </button>
                        ))}
                      </div>
                    </section>
                    <p className="freshness">
                      {forecast.source === "sample"
                        ? "Simulated weather fixture"
                        : "Open-Meteo forecast"}{" "}
                      · Retrieved {clock(forecast.retrieved_at, timezone)} ·
                      Estimates depend on weather and local shading.
                    </p>
                  </>
                ) : (
                  <div className="panel empty-state">
                    Calculating sunlight…{" "}
                    <button
                      className="secondary"
                      onClick={() => void loadForecast(spaceId)}
                    >
                      Retry
                    </button>
                  </div>
                )}
              </>
            )}
            {(tab === "today" || tab === "tasks") && (
              <>
                <section className="ask-panel">
                  <div className="ask-title">
                    <div className="ask-mark">
                      <Sun size={25} />
                    </div>
                    <div>
                      <h2>{t("Ask Dhoop", "धूप से पूछें")}</h2>
                      <p>
                        {t(
                          "Tell me what you need the sun for. I’ll keep looking for a suitable time.",
                          "बताएँ आपको धूप किस काम के लिए चाहिए। मैं सही समय तलाशता रहूँगा।",
                        )}
                      </p>
                    </div>
                  </div>
                  <form onSubmit={submit} className="ask-form">
                    <input
                      aria-label="Your activity request"
                      placeholder={t(
                        "Find a good day to wash my blankets…",
                        "कंबल धोने के लिए अच्छा दिन खोजें…",
                      )}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                    />
                    <button
                      className="primary"
                      disabled={busy || !message.trim()}
                      type="submit"
                    >
                      {busy
                        ? t("Planning…", "योजना बना रहे हैं…")
                        : t("Ask Dhoop", "धूप से पूछें")}
                      <ArrowRight size={17} />
                    </button>
                  </form>
                  <div className="suggestions">
                    {suggestions.map((s) => (
                      <button key={s} onClick={() => setMessage(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="panel tasks-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>{t("My tasks", "मेरे काम")}</h2>
                      <p>
                        {active.length} active · Dhoop checks your forecast in
                        the background
                      </p>
                    </div>
                    {sample && (
                      <button
                        className="secondary"
                        onClick={() => void advance()}
                        disabled={busy}
                      >
                        Advance demo day <ArrowRight size={16} />
                      </button>
                    )}
                  </div>
                  {tasks.length ? (
                    tasks.map(taskCard)
                  ) : (
                    <div className="task-empty">
                      <ListTodo size={25} />
                      <p>
                        Delegate a task to Dhoop and it will start monitoring
                        your space.
                      </p>
                    </div>
                  )}
                </section>
                {activeHistory && (
                  <section className="panel history">
                    <div className="panel-heading">
                      <h2>Agent activity</h2>
                      <button
                        className="icon-button"
                        aria-label="Close activity"
                        onClick={() => setActiveHistory("")}
                      >
                        <X size={18} />
                      </button>
                    </div>
                    {history.length ? (
                      history
                        .slice()
                        .reverse()
                        .map((item) => (
                          <div className="timeline" key={item.id}>
                            <small>
                              {clock(item.at, timezone)} ·{" "}
                              {statusLabel(item.status)}
                            </small>
                            {item.steps.map((step, i) => (
                              <p key={i}>
                                <Check size={14} />
                                {step}
                              </p>
                            ))}
                          </div>
                        ))
                    ) : (
                      <p>No evaluation recorded yet.</p>
                    )}
                  </section>
                )}
              </>
            )}
            {tab === "settings" && (
              <>
                <div className="page-heading">
                  <div>
                    <p className="eyebrow">YOUR HOME</p>
                    <h1>{t("Settings", "सेटिंग्स")}</h1>
                    <p>Manage your spaces and daily preferences.</p>
                  </div>
                </div>
                <section className="panel">
                  <div className="panel-heading">
                    <h2>Saved spaces</h2>
                    <button className="secondary" onClick={() => openEditor()}>
                      <Plus size={16} /> Add space
                    </button>
                  </div>
                  {spaces.map((s) => (
                    <div className="setting-row" key={s.id}>
                      <div>
                        <strong>{s.profile.name}</strong>
                        <p>
                          {s.profile.kind} ·{" "}
                          {s.profile.sectors
                            .map(
                              (x) => directions[Math.round(x.heading / 45) % 8],
                            )
                            .join(", ") || "Unknown direction"}
                        </p>
                      </div>
                      <button
                        className="secondary"
                        onClick={() => openEditor(s)}
                      >
                        Edit
                      </button>
                    </div>
                  ))}
                </section>
                <section className="panel">
                  <h2>{t("Language", "भाषा")}</h2>
                  <div className="setting-row">
                    <p>Choose your preferred language</p>
                    <select
                      value={language}
                      onChange={(e) =>
                        void changeLanguage(e.target.value as "en" | "hi")
                      }
                    >
                      <option value="en">English</option>
                      <option value="hi">हिन्दी</option>
                    </select>
                  </div>
                </section>
                <section className="panel">
                  <h2>Notifications</h2>
                  <div className="setting-row">
                    <div>
                      <strong>Email updates</strong>
                      <p>
                        Enable alerts for suitable windows and changing
                        conditions. Confirm the SNS subscription in your email.
                      </p>
                    </div>
                    <input
                      aria-label="Email notifications"
                      type="checkbox"
                      checked={emailEnabled}
                      onChange={(e) => void changeEmail(e.target.checked)}
                    />
                  </div>
                </section>
              </>
            )}
          </div>
        )}
        <footer>
          Made for the little moments in the sun. <Sun size={14} />
        </footer>
      </main>
      <nav className="bottom-nav">
        {navigation.map(({ id, icon: Icon, en, hi }) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            <Icon size={21} />
            <span>{t(en, hi)}</span>
          </button>
        ))}
        <button onClick={() => openEditor()}>
          <Plus size={22} />
          <span>Add space</span>
        </button>
      </nav>
      {editor && (
        <SpaceEditor
          space={editing}
          onSave={saveSpace}
          onClose={() => setEditor(false)}
        />
      )}
      {editingTask && (
        <TaskEditor
          task={editingTask}
          onClose={() => setEditingTask(null)}
          onSave={async (requirements) => {
            await request(`/tasks/${editingTask.id}`, {
              method: "PATCH",
              body: JSON.stringify({ requirements }),
            });
            await request(`/tasks/${editingTask.id}/evaluate`, {
              method: "POST",
            });
            setEditingTask(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
