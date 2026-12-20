"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  Compass,
  MapPin,
  Plus,
  Sun,
  X,
} from "lucide-react";
import {
  request,
  type Photo,
  type Profile,
  type Sector,
  type Space,
} from "./api";
import { encodeImage } from "./space-camera";

type Location = Pick<Profile, "latitude" | "longitude" | "timezone">;
type AnalysisJob = {job_id: string; status: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED"; result?: Photo; error?: string};
type AnalysisDraft = {jobId: string; name: string; kind: Profile["kind"]; location: Location; heading: number};

async function waitForPhoto(job: AnalysisJob, signal: AbortSignal): Promise<Photo> {
  for (let attempt = 0; attempt < 240; attempt++) {
    signal.throwIfAborted();
    if (job.status === "COMPLETED" && job.result) return job.result;
    if (job.status === "FAILED") throw new Error(job.error || "Photo analysis failed. Try again.");
    await new Promise((resolve) => setTimeout(resolve, 5000));
    job = await request<AnalysisJob>(`/exposure/jobs/${job.job_id}`, {signal});
  }
  throw new Error("Photo analysis is taking longer than expected. Reopen this editor to resume.");
}

const CARDINALS = [
  { label: "N", name: "North", heading: 0 },
  { label: "NE", name: "North-east", heading: 45 },
  { label: "E", name: "East", heading: 90 },
  { label: "SE", name: "South-east", heading: 135 },
  { label: "S", name: "South", heading: 180 },
  { label: "SW", name: "South-west", heading: 225 },
  { label: "W", name: "West", heading: 270 },
  { label: "NW", name: "North-west", heading: 315 },
];

const setupSteps = ["Space", "Location & direction", "One photo", "Confirm"];

function cardinalLabel(heading: number | null | undefined): string {
  if (heading === null || heading === undefined || !Number.isFinite(heading))
    return "Not set";
  const index = Math.round(((heading % 360) + 360) / 45) % 8;
  return `${CARDINALS[index].name} (${CARDINALS[index].label} · ${Math.round(heading)}°)`;
}

export function SpaceEditor({
  space,
  onSave,
  onClose,
}: {
  space?: Space;
  onSave: (profile: Profile) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(space?.profile.name ?? "My window");
  const [kind, setKind] = useState<Profile["kind"]>(
    space?.profile.kind ?? "room",
  );
  const [location, setLocation] = useState<Location | null>(() =>
    space
      ? {
          latitude: space.profile.latitude,
          longitude: space.profile.longitude,
          timezone: space.profile.timezone,
        }
      : null,
  );
  const [detected, setDetected] = useState<Location | null>(null);
  const [locating, setLocating] = useState(false);
  const [facingHeading, setFacingHeading] = useState<number | null>(() => {
    if (space?.profile.facing_heading !== undefined && space?.profile.facing_heading !== null)
      return space.profile.facing_heading;
    if (space?.profile.photo_heading !== undefined && space?.profile.photo_heading !== null)
      return space.profile.photo_heading;
    return space?.profile.sectors?.[0]?.heading ?? null;
  });
  const [compassStatus, setCompassStatus] = useState("");
  const [listeningCompass, setListeningCompass] = useState(false);
  const stopCompass = useRef<(() => void) | null>(null);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [sectors, setSectors] = useState<Sector[]>(
    space?.profile.sectors ?? [],
  );
  const [complete, setComplete] = useState(space?.profile.complete ?? false);
  const [notes, setNotes] = useState(space?.profile.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState(space ? 3 : 0);
  const form = useRef<HTMLFormElement>(null);
  const savedContext = useRef({location, heading: facingHeading, kind});
  const [geometryInvalidated, setGeometryInvalidated] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const draftKey = `dhoop_single_photo_${space?.id ?? "new"}`;

  function applyPhoto(result: Photo) {
    setPhoto(result);
    setPhotoFile(null);
    // An ordinary uncalibrated photo provides qualitative observations only.
    setSectors([]);
    setComplete(false);
    setGeometryInvalidated(true);
    setNotes([result.description, result.visible_sky, ...result.obstacles].filter(Boolean).join(". ").slice(0, 1000));
    advance(2);
  }

  useEffect(() => {
    const stored = sessionStorage.getItem(draftKey);
    if (!stored) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    void (async () => {
      try {
        const draft = JSON.parse(stored) as AnalysisDraft;
        const job = await request<AnalysisJob>(`/exposure/jobs/${draft.jobId}`, {signal: controller.signal});
        setName(draft.name);
        setKind(draft.kind);
        setLocation(draft.location);
        setFacingHeading(draft.heading);
        savedContext.current = {location: draft.location, heading: draft.heading, kind: draft.kind};
        setCompleted(2);
        setStep(2);
        applyPhoto(await waitForPhoto(job, controller.signal));
      } catch (error) {
        if (!controller.signal.aborted) {
          setError((error as Error).message);
          sessionStorage.removeItem(draftKey);
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    })();
    return () => controller.abort();
  }, [draftKey]);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const locationChanged =
    !!space &&
    !!location &&
    (Math.abs(location.latitude - space.profile.latitude) > 0.0001 ||
      Math.abs(location.longitude - space.profile.longitude) > 0.0001 ||
      location.timezone !== space.profile.timezone);

  useEffect(() => () => stopCompass.current?.(), []);

  useEffect(() => {
    form.current?.scrollTo({ top: 0 });
    form.current
      ?.querySelector<HTMLElement>(
        ".setup-panel:not([hidden]) .setup-panel-title",
      )
      ?.focus({ preventScroll: true });
  }, [step]);

  function advance(from: number) {
    setCompleted((current) => Math.max(current, from + 1));
    setStep(from + 1);
    setError("");
  }

  function locate() {
    setError("");
    setDetected(null);
    if (!navigator.geolocation) {
      setError(
        "Location access is unavailable. Open Dhoop on your phone with location enabled.",
      );
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setDetected({
          latitude: coords.latitude,
          longitude: coords.longitude,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError(
          "Couldn't detect your location. Allow location access and try again.",
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function readCompassHeading() {
    stopCompass.current?.();
    setCompassStatus("");
    if (typeof DeviceOrientationEvent === "undefined") {
      setCompassStatus("No compass sensor here — pick a direction below.");
      return;
    }
    const sensor = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<string>;
    };
    try {
      if (
        sensor.requestPermission &&
        (await sensor.requestPermission()) !== "granted"
      ) {
        setCompassStatus("Compass permission denied — pick a direction above.");
        return;
      }
      setListeningCompass(true);
      let gotReading = false;
      const onEvent = (event: DeviceOrientationEvent) => {
        const compass = event as DeviceOrientationEvent & {
          webkitCompassHeading?: number;
          webkitCompassAccuracy?: number;
        };
        let heading: number | null = null;
        if (
          typeof compass.webkitCompassHeading === "number" &&
          compass.webkitCompassHeading >= 0 &&
          compass.webkitCompassAccuracy !== -1
        ) {
          heading = compass.webkitCompassHeading;
        } else if (event.absolute && event.alpha !== null) {
          heading = (360 - event.alpha) % 360;
        }
        if (heading !== null && Number.isFinite(heading)) {
          gotReading = true;
          const rounded = Math.round(((heading % 360) + 360) % 360) % 360;
          setFacingHeading(rounded);
          setCompassStatus(`Detected ${cardinalLabel(rounded)}.`);
          stopCompass.current?.();
          setListeningCompass(false);
        }
      };
      window.addEventListener("deviceorientationabsolute", onEvent);
      window.addEventListener("deviceorientation", onEvent);
      const timer = window.setTimeout(() => {
        if (!gotReading) {
          setCompassStatus("Couldn't read compass — pick a direction below.");
          stopCompass.current?.();
          setListeningCompass(false);
        }
      }, 3000);
      stopCompass.current = () => {
        window.removeEventListener("deviceorientationabsolute", onEvent);
        window.removeEventListener("deviceorientation", onEvent);
        window.clearTimeout(timer);
      };
    } catch {
      setCompassStatus("Compass unavailable — pick a direction below.");
      setListeningCompass(false);
    }
  }

  async function analyzeSinglePhoto() {
    if (!photoFile || !consent || facingHeading === null) return;
    setBusy(true);
    setError("");
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const bitmap = await createImageBitmap(photoFile, {imageOrientation: "from-image"});
      let resized: Blob;
      try {
        resized = await encodeImage(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
      const body = new FormData();
      body.append("image", resized, "window.jpg");
      body.append("consent", "true");
      body.append("heading", String(facingHeading));
      const response = await request<Photo | AnalysisJob>("/exposure/analyze", {
        method: "POST",
        body,
        signal: controller.signal,
      });
      if ("job_id" in response) sessionStorage.setItem(draftKey, JSON.stringify({jobId: response.job_id, name, kind, location, heading: facingHeading}));
      applyPhoto("job_id" in response ? await waitForPhoto(response, controller.signal) : response);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function updateSector(index: number, changes: Partial<Sector>) {
    setSectors((current) =>
      current.map((sector, i) =>
        i === index ? { ...sector, ...changes } : sector,
      ),
    );
    setComplete(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (step === 0) {
      if (!name.trim()) {
        setError("Enter a name for your space.");
        return;
      }
      advance(0);
      return;
    }
    if (step === 1) {
      if (locating || (!location && !detected)) {
        setError("Detect and confirm your location first.");
        return;
      }
      if (detected) {
        setLocation(detected);
        setDetected(null);
      } else if (
        !location ||
        !Number.isFinite(location.latitude) ||
        location.latitude < -90 ||
        location.latitude > 90 ||
        !Number.isFinite(location.longitude) ||
        location.longitude < -180 ||
        location.longitude > 180 ||
        !location.timezone.trim()
      ) {
        setError(
          "Enter valid latitude (-90 to 90), longitude (-180 to 180), and timezone.",
        );
        return;
      }
      if (facingHeading === null) {
        setError("Choose which direction your spot faces.");
        return;
      }
      const nextLocation = detected ?? location;
      const previous = savedContext.current;
      const moved = previous.location && nextLocation && (Math.abs(previous.location.latitude - nextLocation.latitude) > 0.0001 || Math.abs(previous.location.longitude - nextLocation.longitude) > 0.0001 || previous.location.timezone !== nextLocation.timezone);
      if (moved || previous.heading !== facingHeading || previous.kind !== kind) {
        setSectors([]);
        setComplete(false);
        setPhoto(null);
        setPhotoFile(null);
        setNotes("");
        setGeometryInvalidated(true);
        sessionStorage.removeItem(draftKey);
      }
      savedContext.current = {location: nextLocation, heading: facingHeading, kind};
      advance(1);
      return;
    }
    if (step === 2) {
      if (photoFile && consent) {
        await analyzeSinglePhoto();
        return;
      }
      if ((!space || geometryInvalidated) && !photo) {
        setError("Choose one outward photo and consent to its analysis first.");
        return;
      }
      advance(2);
      return;
    }
    if (!name.trim() || !location || facingHeading === null) {
      setError("Confirm your space name, location, and facing direction.");
      return;
    }
    if (
      sectors.some(
        (s) =>
          s.heading < 0 ||
          s.heading >= 360 ||
          s.width <= 0 ||
          s.width > 360 ||
          s.min_elevation >= s.max_elevation,
      )
    ) {
      setError("Check the sky opening directions, widths and angles.");
      return;
    }
    setBusy(true);
    try {
      await onSave({
        ...space?.profile,
        ...location,
        name: name.trim(),
        kind,
        sectors,
        complete,
        facing_heading: facingHeading,
        photo_heading: photo ? facingHeading : geometryInvalidated ? null : space?.profile.photo_heading ?? null,
        photo_pitch: geometryInvalidated ? null : space?.profile.photo_pitch ?? null,
        photo_fov: geometryInvalidated ? null : space?.profile.photo_fov ?? null,
        photo_views: geometryInvalidated ? [] : space?.profile.photo_views ?? [],
        source: photo
          ? "photo-assisted"
          : (geometryInvalidated ? "manual" : space?.profile.source ?? "manual"),
        notes,
      });
      sessionStorage.removeItem(draftKey);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const nextDisabled =
    busy ||
    (step === 0 && !name.trim()) ||
    (step === 1 && (locating || (!location && !detected) || facingHeading === null)) ||
    (step === 2 && (!space || geometryInvalidated) && !photo && (!photoFile || !consent));

  const nextLabel =
    step === 1 && detected
      ? "Confirm location & continue"
      : step === 2
        ? photoFile && consent
          ? "Analyze photo & continue"
          : "Continue"
        : step === 3
          ? "Save my space"
          : "Continue";

  return (
    <div className="overlay" onClick={busy ? undefined : onClose}>
      <section
        className="editor space-editor"
        role="dialog"
        aria-modal="true"
        aria-label={space ? "Edit your space" : "Add a space"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="editor-heading">
          <h2>{space ? "Edit your space" : "Where do you want sunlight?"}</h2>
          <button
            className="icon-button"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
          >
            <X size={21} />
          </button>
        </div>
        <form
          id="space-editor-form"
          ref={form}
          className="editor-form"
          onSubmit={save}
          onInvalidCapture={(event) => {
            const details = (event.target as HTMLElement).closest("details");
            if (details) details.open = true;
          }}
        >
          <nav className="setup-timeline" aria-label="Space setup progress">
            <ol>
              {setupSteps.map((label, index) => (
                <li key={label} className={index < completed ? "done" : ""}>
                  <button
                    type="button"
                    className="setup-step"
                    aria-current={step === index ? "step" : undefined}
                    disabled={busy || locating || index > step}
                    onClick={() => {
                      setStep(index);
                      setError("");
                    }}
                  >
                    <span className="setup-step-node">{index + 1}</span>
                    <span className="setup-step-label">{label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <div className="setup-fields">
            <fieldset
              className="setup-panel"
              hidden={step !== 0}
              disabled={busy || step !== 0}
            >
              <h3 className="setup-panel-title" tabIndex={-1}>
                <Sun size={19} /> Space details
              </h3>
              <p className="field-help">
                Pick the spot where you want to catch winter sunlight.
              </p>
              <div className="form-grid setup-detail-grid">
                <label>
                  <span>
                    Space name{" "}
                    <span className="required-marker" aria-hidden="true">
                      *
                    </span>
                  </span>
                  <input
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  <span>
                    Space type{" "}
                    <span className="required-marker" aria-hidden="true">
                      *
                    </span>
                  </span>
                  <select
                    required
                    value={kind}
                    onChange={(e) => setKind(e.target.value as Profile["kind"])}
                  >
                    <option value="room">Room with a window</option>
                    <option value="balcony">Balcony</option>
                    <option value="rooftop">Rooftop</option>
                    <option value="terrace">Terrace</option>
                    <option value="courtyard">Courtyard</option>
                  </select>
                </label>
              </div>
            </fieldset>

            <fieldset
              className="setup-panel"
              hidden={step !== 1}
              disabled={busy || step !== 1}
            >
              <h3 className="setup-panel-title" tabIndex={-1}>
                <MapPin size={19} /> Location & facing direction
              </h3>
              <p className="field-help">
                {detected
                  ? "New location detected. Confirm to replace the current location or keep the saved values."
                  : location
                    ? space
                      ? locationChanged
                        ? "Location updated (not saved yet)."
                        : "Saved location loaded. Keep it or update below."
                      : "Location confirmed."
                    : "Detect your location so Dhoop can calculate the sun's path."}
              </p>

              {(detected || location) && (
                <div className="setup-status">
                  <MapPin size={19} />
                  <div>
                    <strong>
                      {detected
                        ? "Detected location"
                        : space
                          ? locationChanged
                            ? "Updated location"
                            : "Saved location"
                          : "Confirmed location"}
                    </strong>
                    <p className="field-help">
                      {(() => {
                        const active = detected ?? location!;
                        const lat = Number.isFinite(active.latitude)
                          ? active.latitude.toFixed(5)
                          : "—";
                        const lon = Number.isFinite(active.longitude)
                          ? active.longitude.toFixed(5)
                          : "—";
                        return `${lat}, ${lon} · ${active.timezone || "—"}`;
                      })()}
                    </p>
                  </div>
                </div>
              )}

              {space && location && !detected && (
                <div className="form-grid setup-detail-grid">
                  <label>
                    <span>Latitude *</span>
                    <input
                      type="number"
                      required
                      min={-90}
                      max={90}
                      step="any"
                      value={Number.isFinite(location.latitude) ? location.latitude : ""}
                      onChange={(e) =>
                        setLocation((current) =>
                          current
                            ? { ...current, latitude: e.target.valueAsNumber }
                            : current,
                        )
                      }
                    />
                  </label>
                  <label>
                    <span>Longitude *</span>
                    <input
                      type="number"
                      required
                      min={-180}
                      max={180}
                      step="any"
                      value={Number.isFinite(location.longitude) ? location.longitude : ""}
                      onChange={(e) =>
                        setLocation((current) =>
                          current
                            ? { ...current, longitude: e.target.valueAsNumber }
                            : current,
                        )
                      }
                    />
                  </label>
                  <label>
                    <span>Timezone *</span>
                    <input
                      type="text"
                      required
                      value={location.timezone}
                      onChange={(e) =>
                        setLocation((current) =>
                          current
                            ? { ...current, timezone: e.target.value }
                            : current,
                        )
                      }
                    />
                  </label>
                </div>
              )}

              <div className="setup-action-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={locating}
                  onClick={locate}
                >
                  {locating
                    ? "Detecting…"
                    : location
                      ? "Detect location again"
                      : "Detect my location"}
                </button>
                {detected && location && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setDetected(null)}
                  >
                    Keep saved location
                  </button>
                )}
              </div>

              <div className="setup-section-divider">
                <strong className="setup-subheading">
                  <Compass size={16} />
                  <span>Which direction does your spot face? *</span>
                </strong>
                <p className="field-help">
                  Tap a direction looking outward from your window or balcony,
                  or read it from your phone compass.
                </p>
                <div
                  role="group"
                  aria-label="Outward facing direction"
                  className="direction-grid"
                >
                  {CARDINALS.map((c) => {
                    const selected =
                      facingHeading !== null &&
                      Math.abs(
                        ((facingHeading - c.heading + 540) % 360) - 180,
                      ) <= 22.5;
                    return (
                      <button
                        key={c.label}
                        type="button"
                        className={selected ? "primary" : "secondary"}
                        aria-pressed={selected}
                        onClick={() => {
                          setFacingHeading(c.heading);
                          setCompassStatus("");
                        }}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
                <div className="setup-compass-row">
                  <button
                    type="button"
                    className="secondary"
                    disabled={listeningCompass}
                    onClick={() => void readCompassHeading()}
                  >
                    <Compass size={15} />{" "}
                    {listeningCompass
                      ? "Reading compass…"
                      : "Use phone compass"}
                  </button>
                  <span
                    className={`direction-pill${facingHeading !== null ? " active" : ""}`}
                  >
                    {facingHeading !== null
                      ? cardinalLabel(facingHeading)
                      : "No direction selected"}
                  </span>
                </div>
                {compassStatus && (
                  <p role="status" className="field-help compass-status">
                    {compassStatus}
                  </p>
                )}
              </div>
            </fieldset>

            <fieldset
              className="setup-panel"
              hidden={step !== 2}
              disabled={busy || step !== 2}
            >
              <h3 className="setup-panel-title" tabIndex={-1}>
                <Camera size={19} /> One outward photo
              </h3>
              <p className="field-help">
                Take or upload one photo looking outward towards{" "}
                <strong>{cardinalLabel(facingHeading)}</strong>. Gemini will
                spot visible sky openings, buildings, trees, and overhangs. The
                estimate uses your confirmed facing direction when precise angles are unavailable.
              </p>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>
                  I agree to send this photo to Gemini to identify visible sky
                  and obstructions. Images are briefly stored privately for analysis and then deleted.
                </span>
              </label>
              <label>
                <span>Choose outward photo (JPEG, PNG or WebP)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  disabled={!consent || busy}
                  onChange={(e) => {
                    setPhotoFile(e.target.files?.[0] ?? null);
                    setError("");
                  }}
                />
              </label>
              {photo && (
                <div className="setup-status">
                  <Check size={19} />
                  <div>
                    <strong>Photo analyzed</strong>
                    <p className="field-help">{photo.visible_sky}</p>
                  </div>
                </div>
              )}
            </fieldset>

            <fieldset
              className="setup-panel"
              hidden={step !== 3}
              disabled={busy || step !== 3}
            >
              <h3 className="setup-panel-title" tabIndex={-1}>
                <Check size={19} /> Confirm your space
              </h3>
              <div className="setup-review">
                <div>
                  <span>Space</span>
                  <strong>{name}</strong>
                  <small>
                    {kind === "room"
                      ? "Room with a window"
                      : kind.charAt(0).toUpperCase() + kind.slice(1)}
                  </small>
                </div>
                <div>
                  <span>Location</span>
                  <strong>
                    <Check size={15} />{" "}
                    {locationChanged ? "Updated" : "Confirmed"}
                  </strong>
                  {location && <small>{location.timezone}</small>}
                </div>
                <div>
                  <span>Facing</span>
                  <strong>
                    <Compass size={15} /> {cardinalLabel(facingHeading)}
                  </strong>
                  <small>
                    {complete
                      ? "Openings confirmed"
                      : photo
                        ? "Photo-assisted"
                        : "Direction only"}
                  </small>
                </div>
              </div>

              {photo && (
                <div className="photo-result" role="status">
                  <div className="photo-result-head">
                    <strong>From your photo</strong>
                    <span>Used to estimate open sky</span>
                  </div>
                  <p>{photo.description}</p>
                  {photo.obstacles.length > 0 && (
                    <div className="obstacle-chips" aria-label="Nearby obstacles">
                      {photo.obstacles.map((obstacle, i) => (
                        <span key={i}>{obstacle}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <details className="space-disclosure">
                <summary>
                  Advanced: edit sky angles <ChevronDown size={17} />
                </summary>
                <div className="disclosure-content">
                  {sectors.map((sector, i) => (
                    <fieldset className="space-sector" key={i}>
                      <legend>Sky opening {i + 1}</legend>
                      <div className="form-grid">
                        {(
                          [
                            ["heading", "Direction (° from north)", 359.99, 0],
                            ["width", "Width (°)", 360, 0.01],
                            ["min_elevation", "Lower sky angle (°)", 90, 0],
                            ["max_elevation", "Upper sky angle (°)", 90, 0],
                          ] as const
                        ).map(([field, label, max, min]) => (
                          <label key={field}>
                            <span>{label}</span>
                            <input
                              type="number"
                              required
                              min={min}
                              max={max}
                              step="any"
                              value={sector[field]}
                              onChange={(e) =>
                                updateSector(i, {
                                  [field]: e.target.valueAsNumber,
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setSectors((current) =>
                            current.filter((_, index) => index !== i),
                          );
                          setComplete(false);
                        }}
                      >
                        Remove opening
                      </button>
                    </fieldset>
                  ))}
                  <button
                    type="button"
                    className="text-button"
                    disabled={sectors.length >= 36}
                    onClick={() => {
                      setSectors((current) => [
                        ...current,
                        {
                          heading: facingHeading ?? 0,
                          width: 90,
                          min_elevation: 10,
                          max_elevation: 80,
                        },
                      ]);
                      setComplete(false);
                    }}
                  >
                    <Plus size={16} /> Add sky opening
                  </button>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={complete}
                      onChange={(e) => setComplete(e.target.checked)}
                    />
                    I've checked all directions and confirm other angles are
                    blocked.
                  </label>
                  <label>
                    Notes about shade (optional)
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </label>
                </div>
              </details>
            </fieldset>
          </div>
        </form>
        <div className="space-editor-actions">
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="setup-action-row">
            {step > 0 && (
              <button
                type="button"
                className="secondary"
                disabled={busy || locating}
                onClick={() => {
                  setStep((current) => current - 1);
                  setError("");
                }}
              >
                <ArrowLeft size={17} /> Back
              </button>
            )}
            <button
              form="space-editor-form"
              type="submit"
              className="primary"
              disabled={nextDisabled}
            >
              {busy ? "Working…" : nextLabel}
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
