"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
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
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  Trash2,
  Wind,
  X,
} from "lucide-react";
import {
  clock,
  dateLabel,
  request,
  startCognitoSignIn,
  type Forecast,
  type History,
  type Hour,
  type Profile,
  type Requirements,
  type Space,
  type Task,
} from "./api";
import { SpaceEditor } from "./space-editor";

const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const navigation = [
  { id: "today", icon: Home, en: "Today", hi: "आज" },
  { id: "tasks", icon: ListTodo, en: "My tasks", hi: "मेरे काम" },
  { id: "settings", icon: Settings, en: "Settings", hi: "सेटिंग्स" },
];
const suggestions = [
  "Notify me when direct sunlight arrives",
  "Find time to dry my blankets",
  "When can I sit in the sun?",
  "Find 2 hours of sun for my plants",
];
type AppAlert = {
  id: number;
  message: string;
  kind: "success" | "notification";
};

function AppToast({
  alert,
  onDismiss,
}: {
  alert: AppAlert;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(alert.id), 8000);
    return () => window.clearTimeout(timer);
  }, [alert.id, onDismiss]);
  const Icon = alert.kind === "success" ? CheckCircle2 : Bell;
  return (
    <div className={`app-toast ${alert.kind}`} role="status">
      <Icon size={21} />
      <div>
        <strong>{alert.kind === "success" ? "Done" : "Dhoop update"}</strong>
        <p>{alert.message}</p>
      </div>
      <button
        className="icon-button"
        aria-label="Dismiss alert"
        onClick={() => onDismiss(alert.id)}
      >
        <X size={17} />
      </button>
    </div>
  );
}

function SpaceDeleteDialog({
  target,
  linkedTasks,
  busy,
  error,
  onClose,
  onDelete,
}: {
  target: Space;
  linkedTasks: Task[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onDelete: (cancelTasks: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      aria-labelledby="delete-space-title"
      aria-describedby="delete-space-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="confirm-icon">
        <Trash2 size={24} />
      </div>
      <h2 id="delete-space-title">Delete {target.profile.name}?</h2>
      <p id="delete-space-description">
        This removes the saved location and sunlight profile. You cannot undo
        this action.
      </p>
      {linkedTasks.length > 0 && (
        <div className="confirm-warning">
          <AlertTriangle size={19} />
          <div>
            <strong>
              {linkedTasks.length} active{" "}
              {linkedTasks.length === 1 ? "task" : "tasks"}
            </strong>
            <p>
              Deleting this space will cancel these tasks and stop their
              monitoring. Their activity history will stay available.
            </p>
            <ul>
              {linkedTasks.map((task) => (
                <li key={task.id}>{task.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="confirm-actions">
        <button
          className="secondary"
          autoFocus
          disabled={busy}
          onClick={onClose}
        >
          Keep space
        </button>
        <button
          className="danger-button"
          disabled={busy}
          onClick={() => onDelete(linkedTasks.length > 0)}
        >
          {busy
            ? "Deleting..."
            : linkedTasks.length
              ? "Cancel tasks & delete"
              : "Delete space"}
        </button>
      </div>
    </dialog>
  );
}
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

function preferredSunHour(forecast: Forecast, dayIndex: number) {
  const zone = forecast.space.profile.timezone;
  const date = forecast.days[dayIndex]?.date;
  const dayHours = forecast.hours.filter((hour) => localDate(hour.start, zone) === date);
  if (!dayHours.length) return 0;
  const windows = (forecast.sun_windows ?? []).filter((window) => window.confirmed && window.weather_sun && localDate(window.start, zone) === date);
  const window = windows.find((item) => new Date(item.end).getTime() > Date.now()) ?? windows[0];
  if (window) {
    const timestamp = new Date(window.start).getTime();
    const index = dayHours.findIndex((hour) => new Date(hour.start).getTime() <= timestamp && timestamp < new Date(hour.end).getTime());
    if (index >= 0) return index;
  }
  return dayHours.reduce((best, hour, index) => hour.direct_seconds > dayHours[best].direct_seconds ||
    (hour.direct_seconds === dayHours[best].direct_seconds && hour.elevation > dayHours[best].elevation) ? index : best, 0);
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
            r={h.direct_seconds > 0 ? 4 : 2.5}
            fill={h.direct_seconds > 0 ? "#e5a328" : "#c3bcad"}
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
        } else void startCognitoSignIn();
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
  const directReminder = requirements.activity === "direct_sun";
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
              {directReminder ? "Minimum opening duration (minutes)" : "Activity duration (hours)"}
              <input
                type="number"
                min={directReminder ? 5 : 0.5}
                max={directReminder ? 720 : 12}
                step={directReminder ? 5 : 0.5}
                value={directReminder ? Math.round(requirements.duration_hours * 60) : requirements.duration_hours}
                onChange={(e) =>
                  setRequirements((p) => ({
                    ...p,
                    duration_hours: Number(e.target.value) / (directReminder ? 60 : 1),
                  }))
                }
              />
            </label>
            <label>
              {directReminder ? "Minimum expected sunlight (minutes)" : "Minimum direct sun (hours)"}
              <input
                type="number"
                min="0"
                max={directReminder ? 720 : 12}
                step={directReminder ? 1 : 0.5}
                value={directReminder ? Math.round(requirements.minimum_sun_hours * 60) : requirements.minimum_sun_hours}
                onChange={(e) =>
                  setRequirements((p) => ({
                    ...p,
                    minimum_sun_hours: Number(e.target.value) / (directReminder ? 60 : 1),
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
          {!directReminder && <label>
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
          </label>}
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
  const [deleteTarget, setDeleteTarget] = useState<Space | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [alerts, setAlerts] = useState<AppAlert[]>([]);
  const alertId = useRef(0);
  const previousNotifications = useRef<Set<string> | null>(null);
  const refreshId = useRef(0);
  const forecastId = useRef(0);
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
    [spaceMenuOpen, setSpaceMenuOpen] = useState(false),
    [activeHistory, setActiveHistory] = useState(""),
    [historyLoading, setHistoryLoading] = useState(false),
    [evaluatingTaskId, setEvaluatingTaskId] = useState("");
  const spaceMenuRef = useRef<HTMLDivElement>(null);
  const [readNotifications, setReadNotifications] = useState<Set<string>>(
    () => new Set(),
  );
  const unread = notifications.filter(
    (notice) => !readNotifications.has(notice.id),
  ).length;
  const emitAlert = useCallback(
    (message: string, kind: AppAlert["kind"] = "success") => {
      const alert = { id: ++alertId.current, message, kind };
      setAlerts((current) => [...current.slice(-2), alert]);
    },
    [],
  );
  const dismissAlert = useCallback(
    (id: number) =>
      setAlerts((current) => current.filter((alert) => alert.id !== id)),
    [],
  );
  useEffect(() => {
    if (showNotifications)
      setReadNotifications(
        (current) =>
          new Set([...current, ...notifications.map((notice) => notice.id)]),
      );
  }, [showNotifications, notifications]);
  useEffect(() => {
    if (!spaceMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        spaceMenuRef.current &&
        !spaceMenuRef.current.contains(event.target as Node)
      ) {
        setSpaceMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSpaceMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [spaceMenuOpen]);
  const space = spaces.find((s) => s.id === spaceId),
    timezone = space?.profile.timezone || "Asia/Kolkata";
  const refresh = useCallback(async () => {
    const revision = ++refreshId.current;
    try {
      const [available, taskList, health, notices] = await Promise.all([
        request<Space[]>("/spaces"),
        request<Task[]>("/tasks"),
        request<{ weather: string }>("/health"),
        request<typeof notifications>("/notifications"),
      ]);
      if (revision !== refreshId.current) return;
      setSpaces(available);
      setTasks(taskList);
      setSample(health.weather === "sample");
      const sorted = notices.slice().sort((a, b) => b.at.localeCompare(a.at));
      if (previousNotifications.current) {
        const incoming = sorted.filter(
          (notice) => !previousNotifications.current!.has(notice.id),
        );
        incoming
          .slice(0, 3)
          .reverse()
          .forEach((notice) => emitAlert(notice.message, "notification"));
      }
      previousNotifications.current = new Set(
        notices.map((notice) => notice.id),
      );
      setNotifications(sorted);
      setSpaceId((current) =>
        available.some((s) => s.id === current)
          ? current
          : available[0]?.id || "",
      );
    } catch (e) {
      if (revision === refreshId.current) setError((e as Error).message);
    } finally {
      if (revision === refreshId.current) setLoading(false);
    }
  }, [emitAlert]);
  const loadForecast = useCallback(async (id: string) => {
    const revision = ++forecastId.current;
    if (!id) {
      setForecast(null);
      return;
    }
    setForecast((current) => (current?.space.id === id ? current : null));
    try {
      const result = await request<Forecast>(`/spaces/${id}/forecast`);
      if (revision !== forecastId.current) return;
      setForecast(result);
      setDayIndex(0);
      setHourIndex(preferredSunHour(result, 0));
    } catch (e) {
      if (revision !== forecastId.current) return;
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
  const daySunWindows = (forecast?.sun_windows ?? []).filter(
    (window) => localDate(window.start, timezone) === selectedDay?.date,
  );
  const dayReferenceWindows = (forecast?.reference_windows ?? []).filter(
    (window) => localDate(window.start, timezone) === selectedDay?.date,
  );
  const dayExplanation = selectedDay
    ? forecast?.sun_explanations?.[selectedDay.date]
    : undefined;
  const confirmedSunWindows = daySunWindows.filter((window) => window.confirmed);
  const availableSunWindows = confirmedSunWindows.filter((window) => window.weather_sun);
  const availableRefWindows = dayReferenceWindows.filter((window) => window.weather_sun);
  const nextConfirmedWindow = availableSunWindows.find((window) => new Date(window.end).getTime() > Date.now()) ?? availableSunWindows[0];
  const nextRefWindow = availableRefWindows.find((window) => new Date(window.end).getTime() > Date.now()) ?? availableRefWindows[0];
  const nextSunWindow = nextConfirmedWindow ?? (!space?.profile.complete ? nextRefWindow : undefined);
  const isReferenceOpportunity = !nextConfirmedWindow && !!nextSunWindow;
  const displayedSunWindows = confirmedSunWindows.length
    ? confirmedSunWindows
    : !space?.profile.complete && availableRefWindows.length
      ? availableRefWindows
      : daySunWindows.filter((window) => window.weather_sun);
  const active = tasks.filter(
    (t) => !["COMPLETED", "CANCELLED", "EXPIRED"].includes(t.status),
  );
  const sunReminder = active.find((task) => task.space_id === spaceId && task.requirements.activity === "direct_sun");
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
    emitAlert(`${saved.profile.name} ${editing ? "updated" : "added"}.`);
    await refresh();
    setSpaceId(saved.id);
    await loadForecast(saved.id);
  }
  async function deleteSpace(target: Space, cancelTasks: boolean) {
    setBusy(true);
    setDeleteError("");
    try {
      await request<void>(
        `/spaces/${target.id}${cancelTasks ? "?cancel_tasks=true" : ""}`,
        { method: "DELETE" },
      );
      refreshId.current += 1;
      setSpaces((current) => current.filter((item) => item.id !== target.id));
      setSpaceId((current) =>
        current === target.id
          ? spaces.find((item) => item.id !== target.id)?.id || ""
          : current,
      );
      if (spaceId === target.id) {
        forecastId.current += 1;
        setForecast(null);
      }
      if (cancelTasks)
        setTasks((current) =>
          current.map((task) =>
            task.space_id === target.id && task.next_check
              ? {
                  ...task,
                  status: "CANCELLED",
                  recommendation: null,
                  next_check: null,
                  reason:
                    "Cancelled because the associated space was selected for deletion.",
                  agent_explanation: undefined,
                }
              : task,
          ),
        );
      if (editing?.id === target.id) {
        setEditor(false);
        setEditing(undefined);
      }
      setDeleteTarget(null);
      emitAlert(
        `${target.profile.name} deleted.${cancelTasks ? " Linked tasks cancelled." : ""}`,
      );
      await refresh();
    } catch (e) {
      setDeleteError((e as Error).message);
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  async function demoSpace() {
    setBusy(true);
    try {
      const saved = await request<Space>("/spaces", {
        method: "POST",
        body: JSON.stringify({
          name: "Kolkata — rooftop",
          latitude: 22.5726,
          longitude: 88.3639,
          timezone: "Asia/Kolkata",
          kind: "rooftop",
          source: "manual",
          notes: "Sample demonstration space",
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
      emitAlert("Task added. Dhoop will monitor your sunlight.");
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
      const updated = await request<Task>(`/tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      emitAlert(
        status === "COMPLETED" && updated.status === "MONITORING"
          ? "Activity completed. Dhoop will monitor the next occurrence."
          : `Task ${statusLabel(updated.status).toLowerCase()}.`,
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function enableSunReminder() {
    if (!spaceId || sunReminder || busy) return;
    setBusy(true);
    setError("");
    try {
      await request<Task>(`/spaces/${spaceId}/sun-reminder`, { method: "PUT" });
      emitAlert("Daily sunlight reminder enabled.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function inspectTask(id: string, forceOpen = false) {
    if (!forceOpen && activeHistory === id) {
      setActiveHistory("");
      return;
    }
    setActiveHistory(id);
    setHistoryLoading(true);
    try {
      setHistory(await request<History[]>(`/tasks/${id}/history`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setHistoryLoading(false);
    }
  }
  async function evaluateTask(id: string) {
    setEvaluatingTaskId(id);
    setError("");
    try {
      await request<Task>(`/tasks/${id}/evaluate`, { method: "POST" });
      await refresh();
      if (activeHistory === id) {
        await inspectTask(id, true);
      }
      emitAlert("Checked latest forecast and updated task.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEvaluatingTaskId("");
    }
  }
  async function advance() {
    setBusy(true);
    try {
      await request("/demo/advance", { method: "POST" });
      await refresh();
      await loadForecast(spaceId);
      if (activeHistory) await inspectTask(activeHistory, true);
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
      emitAlert(value ? "Email updates enabled." : "Email updates disabled.");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const taskCard = (task: Task) => {
    const taskSpace = spaces.find((s) => s.id === task.space_id);
    const taskTz = taskSpace?.profile.timezone || timezone;
    const isTerminal = ["COMPLETED", "CANCELLED", "EXPIRED"].includes(
      task.status,
    );
    const isHistoryOpen = activeHistory === task.id;
    const isEvaluating = evaluatingTaskId === task.id;

    return (
      <article
        className={`task-card${isHistoryOpen ? " expanded" : ""}`}
        key={task.id}
      >
        <div className="task-icon">
          {task.recommendation ? <Sun size={19} /> : <ListTodo size={19} />}
        </div>
        <div className="task-copy">
          <div className="task-heading">
            <div className="task-title-group">
              <strong>{task.message}</strong>
              {taskSpace && (
                <span className="task-space-tag">{taskSpace.profile.name}</span>
              )}
            </div>
            <span className={`task-state ${task.status.toLowerCase()}`}>
              {statusLabel(task.status)}
            </span>
          </div>
          {task.recommendation ? (
            <div className="task-window">
              <div className="task-window-time">
                <Sun size={14} />
                <strong>
                  {dateLabel(localDate(task.recommendation.start, taskTz))},{" "}
                  {clock(task.recommendation.start, taskTz)} –{" "}
                  {clock(task.recommendation.end, taskTz)}
                </strong>
              </div>
              <small>
                {duration(task.recommendation.sunshine_hours)} expected direct
                sunlight · {task.recommendation.reason}
              </small>
            </div>
          ) : (
            <p className="task-status-note">
              {task.reason || "Waiting for the first evaluation"}
            </p>
          )}
          {task.agent_explanation && (
            <p className="task-explanation">{task.agent_explanation}</p>
          )}
          <div className="task-actions">
            <button
              aria-expanded={isHistoryOpen}
              className={isHistoryOpen ? "active" : ""}
              onClick={() => void inspectTask(task.id)}
            >
              {isHistoryOpen ? "Hide activity" : "Activity log"}
              <ChevronDown
                size={13}
                className={isHistoryOpen ? "rotated" : ""}
              />
            </button>
            {!isTerminal && (
              <>
                <button
                  disabled={isEvaluating}
                  onClick={() => void evaluateTask(task.id)}
                >
                  <RefreshCw
                    size={12}
                    className={isEvaluating ? "spinning" : ""}
                  />
                  {isEvaluating ? "Checking…" : "Check now"}
                </button>
                <button onClick={() => setEditingTask(task)}>
                  Adjust requirements
                </button>
                {task.requirements.activity !== "direct_sun" && (
                  <>
                    <button
                      onClick={() => void updateTask(task.id, "IN_PROGRESS")}
                    >
                      Start activity
                    </button>
                    <button
                      onClick={() => void updateTask(task.id, "COMPLETED")}
                    >
                      Mark complete
                    </button>
                    <button
                      onClick={() => void updateTask(task.id, "POSTPONED")}
                    >
                      Postpone
                    </button>
                  </>
                )}
                <button
                  className="danger-link"
                  onClick={() => void updateTask(task.id, "CANCELLED")}
                >
                  {task.requirements.activity === "direct_sun"
                    ? "Turn off reminder"
                    : "Cancel"}
                </button>
              </>
            )}
          </div>
          {isHistoryOpen && (
            <div className="task-history">
              <div className="task-history-head">
                <span>Agent activity</span>
                <button
                  className="icon-button"
                  aria-label="Close activity"
                  onClick={() => setActiveHistory("")}
                >
                  <X size={15} />
                </button>
              </div>
              {historyLoading ? (
                <p className="task-history-empty">Loading activity…</p>
              ) : history.length ? (
                history
                  .slice()
                  .reverse()
                  .map((item) => (
                    <div className="timeline" key={item.id}>
                      <small>
                        {clock(item.at, taskTz)} · {statusLabel(item.status)}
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
                <p className="task-history-empty">
                  No evaluation recorded yet. Click{" "}
                  <strong>Check now</strong> to run one immediately.
                </p>
              )}
            </div>
          )}
        </div>
      </article>
    );
  };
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
          <div className="space-picker" ref={spaceMenuRef}>
            <button
              type="button"
              className={`space-trigger${spaceMenuOpen ? " open" : ""}`}
              aria-label="Selected space"
              aria-haspopup="listbox"
              aria-expanded={spaceMenuOpen}
              onClick={() => setSpaceMenuOpen((open) => !open)}
            >
              <span className="space-trigger-pin">
                <MapPin size={15} />
              </span>
              <span className="space-trigger-name">
                {space ? space.profile.name : t("Select a space", "जगह चुनें")}
              </span>
              {space && (
                <span className="space-trigger-kind">{space.profile.kind}</span>
              )}
              <ChevronDown
                size={15}
                className={spaceMenuOpen ? "rotated" : ""}
              />
            </button>
            {spaceMenuOpen && (
              <div
                className="space-menu"
                role="listbox"
                aria-label="Saved spaces"
              >
                {spaces.length > 0 ? (
                  <div className="space-menu-list">
                    {spaces.map((s) => {
                      const selected = s.id === spaceId;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={`space-option${selected ? " selected" : ""}`}
                          onClick={() => {
                            setSpaceId(s.id);
                            setSpaceMenuOpen(false);
                          }}
                        >
                          <div className="space-option-copy">
                            <strong>{s.profile.name}</strong>
                            <small>
                              {s.profile.kind}
                              {s.profile.facing_heading !== null &&
                              s.profile.facing_heading !== undefined
                                ? ` · ${directions[Math.round(s.profile.facing_heading / 45) % 8]}`
                                : ""}
                            </small>
                          </div>
                          {selected && <Check size={15} />}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="space-menu-empty">No saved spaces yet.</p>
                )}
                <div className="space-menu-footer">
                  <button
                    type="button"
                    className="space-menu-add"
                    onClick={() => {
                      setSpaceMenuOpen(false);
                      openEditor();
                    }}
                  >
                    <Plus size={14} />
                    {t("Add a space", "नई जगह जोड़ें")}
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="top-actions">
            {space && (
              <button
                type="button"
                className="top-edit-space"
                aria-label="Edit space"
                onClick={() => openEditor(space)}
              >
                <Pencil size={15} />
                <span>{t("Edit space", "जगह बदलें")}</span>
              </button>
            )}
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
              aria-label={
                unread ? `Notifications, ${unread} unread` : "Notifications"
              }
              aria-expanded={showNotifications}
              onClick={() => setShowNotifications(!showNotifications)}
            >
              <Bell size={19} />
              {unread > 0 && <i />}
            </button>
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
              notifications.map((n) => (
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
        {loading ? (
          <div className="empty-state">Loading your sunlight…</div>
        ) : !space && tab === "today" ? (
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
              Discover when your room, balcony, terrace or rooftop will receive
              sunlight, and let Dhoop find the best time for everyday
              activities.
            </p>
            <button className="primary" onClick={() => openEditor()}>
              Set up my space <ArrowRight size={19} />
            </button>
            {sample && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void demoSpace()}
              >
                Explore a sample Kolkata rooftop
              </button>
            )}
          </section>
        ) : (
          <div className="content">
            {tab === "today" && space && (
              <>
                <div className="page-heading">
                  <div>
                    <p className="eyebrow">
                      {t("YOUR DAILY SUNLIGHT", "आपकी दैनिक धूप")}
                    </p>
                    <h1>
                      {t("Today's sun window", "आज की धूप का समय")}
                    </h1>
                    <p>
                      {selectedDay
                        ? dateLabel(selectedDay.date)
                        : "Calculating your personalized sunlight"}{" "}
                      · {space.profile.name}
                    </p>
                  </div>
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
                          {selectedDay.sunshine_hours > 0 && selectedDay.sunshine_hours < 1 ? Math.max(1, Math.round(selectedDay.sunshine_hours * 60)) : selectedDay.sunshine_hours.toFixed(1)}
                          <span>{selectedDay.sunshine_hours > 0 && selectedDay.sunshine_hours < 1 ? "min" : "h"}</span>
                        </div>
                        <p className="hero-range">
                          Estimate range {selectedDay.upper_hours > 0 && selectedDay.upper_hours < 1
                            ? `${Math.round(selectedDay.lower_hours * 60)}–${Math.round(selectedDay.upper_hours * 60)} min`
                            : `${selectedDay.lower_hours.toFixed(1)}–${selectedDay.upper_hours.toFixed(1)} h`}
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
                            <small>
                              Next sunlight opportunity
                            </small>
                            <strong>
                              {nextSunWindow
                                ? `${clock(nextSunWindow.start, timezone)} – ${clock(nextSunWindow.end, timezone)}`
                                : confirmedSunWindows.length
                                  ? "Opening aligns · cloudy forecast"
                                  : dayExplanation?.code === "blocked"
                                    ? "Blocked by saved shade angles"
                                    : space.profile.complete
                                      ? "Sun path misses this opening"
                                      : "Confirm your facing direction"}
                            </strong>
                          </div>
                        </div>
                        <div style={{ marginTop: "0.75rem" }}>
                          <button
                            className={sunReminder ? "secondary" : "primary"}
                            disabled={busy || !!sunReminder}
                            onClick={() => void enableSunReminder()}
                          >
                            <Bell size={17} />{" "}
                            {sunReminder ? "Reminder enabled" : "Notify me"}
                          </button>
                        </div>
                      </div>
                      <SunPath
                        hours={hours}
                        selected={hourIndex}
                        onSelect={setHourIndex}
                        timezone={timezone}
                      />
                    </section>
                    <section className="panel direct-sun-panel">
                      <div className="panel-heading">
                        <div>
                          <h2>{t("Direct sunlight timing", "सीधी धूप का समय")}</h2>
                          <p>When the sun aligns with your opening.</p>
                        </div>
                      </div>
                      {displayedSunWindows.length ? (
                        <div className="direct-sun-list">
                          {displayedSunWindows.map((window) => (
                            <div className="direct-sun-row" key={`${window.start}-${window.confirmed}`}>
                              <Sun size={20} />
                              <div>
                                <strong>{clock(window.start, timezone)} – {clock(window.end, timezone)}</strong>
                                <p>{directions[Math.round(window.azimuth / 45) % 8]} {Math.round(window.azimuth)}° · Sun elevation {Math.round(window.elevation)}° near start</p>
                              </div>
                              <div>
                                <strong>{window.weather_sun ? `${window.expected_seconds < 60 ? "<1" : Math.round(window.expected_seconds / 60)} min expected` : "No direct sun forecast"}</strong>
                                {window.confirmed && <p>Confirmed opening</p>}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="field-help">
                          {dayExplanation?.message ||
                            (space.profile.complete
                              ? "The sun's path does not enter the confirmed opening on this day. Check the window direction and visible sky angles if that looks wrong."
                              : "No confirmed direct-sun interval. Review the facing direction or visible sky angles in your space to improve the estimate.")}
                        </p>
                      )}
                      {confirmedSunWindows.length === 0 && space.profile.complete && availableRefWindows.length > 0 && (
                        <p className="field-help">
                          Direction-based reference: the sun approaches this side around{" "}
                          <strong>
                            {availableRefWindows.map((window) => `${clock(window.start, timezone)} – ${clock(window.end, timezone)}`).join(", ")}
                          </strong>
                          . Check your saved opening angles in Edit space if that looks unexpected.
                        </p>
                      )}
                      <p className="field-help">The daily reminder checks the latest forecast and alerts up to 30 minutes before an expected interval. Enable email alerts in Settings to receive reminders with the browser closed.</p>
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
                      </div>
                      <div className="week-grid">
                        {forecast.days.map((day, i) => (
                          <button
                            key={day.date}
                            className={dayIndex === i ? "day selected" : "day"}
                            onClick={() => {
                              setDayIndex(i);
                              setHourIndex(preferredSunHour(forecast, i));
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
                            <strong>{day.sunshine_hours > 0 && day.sunshine_hours < 1 ? `${Math.max(1, Math.round(day.sunshine_hours * 60))}m` : `${day.sunshine_hours.toFixed(1)}h`}</strong>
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
            {tab === "tasks" && (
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
                      disabled={!spaceId}
                      placeholder={t(
                        "Find a good day to wash my blankets…",
                        "कंबल धोने के लिए अच्छा दिन खोजें…",
                      )}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                    />
                    <button
                      className="primary"
                      disabled={busy || !spaceId || !message.trim()}
                      type="submit"
                    >
                      {busy
                        ? t("Planning…", "योजना बना रहे हैं…")
                        : t("Ask Dhoop", "धूप से पूछें")}
                      <ArrowRight size={17} />
                    </button>
                  </form>
                  {!spaceId && (
                    <p className="field-help">
                      Add a space to create new tasks. Your previous tasks
                      remain below.
                    </p>
                  )}
                  <div className="suggestions">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        disabled={!spaceId}
                        onClick={() => setMessage(s)}
                      >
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
                  {tasks.some((task) => task.status !== "CANCELLED") ? (
                    tasks
                      .filter((task) => task.status !== "CANCELLED")
                      .map(taskCard)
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
                      <div style={{ display: "flex", gap: "8px" }}>
                        <button
                          className="secondary"
                          onClick={() => openEditor(s)}
                        >
                          Edit
                        </button>
                        <button
                          className="secondary"
                          disabled={busy}
                          aria-label={`Delete ${s.profile.name}`}
                          onClick={() => {
                            setDeleteError("");
                            setDeleteTarget(s);
                          }}
                        >
                          <Trash2 size={15} /> Delete
                        </button>
                      </div>
                    </div>
                  ))}
                  {!spaces.length && (
                    <p className="field-help">
                      No saved spaces. Add one to start forecasting sunlight.
                    </p>
                  )}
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
                {process.env.NEXT_PUBLIC_COGNITO_DOMAIN &&
                  process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID && (
                    <section className="panel">
                      <h2>{t("Account", "खाता")}</h2>
                      <div className="setting-row">
                        <div>
                          <strong>{t("Session", "सत्र")}</strong>
                          <p>
                            {t(
                              "Sign out of your account on this device.",
                              "इस डिवाइस पर अपने खाते से साइन आउट करें।",
                            )}
                          </p>
                        </div>
                        <SignIn />
                      </div>
                    </section>
                  )}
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
            emitAlert("Task requirements updated.");
            await refresh();
          }}
        />
      )}
      <div className="app-alert-stack">
        {error && (
          <div className="app-toast error-toast" role="alert">
            <AlertTriangle size={21} />
            <div>
              <strong>Something went wrong</strong>
              <p>{error}</p>
            </div>
            <button
              className="icon-button"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <X size={17} />
            </button>
          </div>
        )}
        {alerts.map((alert) => (
          <AppToast key={alert.id} alert={alert} onDismiss={dismissAlert} />
        ))}
      </div>
      {deleteTarget && (
        <SpaceDeleteDialog
          target={deleteTarget}
          linkedTasks={tasks.filter(
            (task) => task.space_id === deleteTarget.id && !!task.next_check,
          )}
          busy={busy}
          error={deleteError}
          onClose={() => {
            setDeleteTarget(null);
            setDeleteError("");
          }}
          onDelete={(cancelTasks) =>
            void deleteSpace(deleteTarget, cancelTasks)
          }
        />
      )}
    </div>
  );
}
