"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronDown,
  MapPin,
  Plus,
  Sun,
  X,
} from "lucide-react";
import {
  request,
  type Photo,
  type PhotoGeometry,
  type Profile,
  type Sector,
  type Space,
} from "./api";
import { SpaceCamera, type CapturedView } from "./space-camera";

type Location = Pick<Profile, "latitude" | "longitude" | "timezone">;
const setupSteps = ["Space details", "Location", "Photo scan", "Review"];

type AnalysisJob = { job_id: string; status: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED"; result?: Photo; error?: string };
type AnalysisDraft = { jobId: string; name: string; kind: Profile["kind"]; location: Location; geometries: PhotoGeometry[] };

async function waitForPhoto(job: AnalysisJob, signal: AbortSignal): Promise<Photo> {
  for (let attempt = 0; attempt < 240; attempt++) {
    signal.throwIfAborted();
    if (job.status === "COMPLETED" && job.result) return job.result;
    if (job.status === "FAILED") throw new Error(job.error || "Photo analysis failed. Please try again.");
    await new Promise((resolve) => setTimeout(resolve, 5000));
    job = await request<AnalysisJob>(`/exposure/jobs/${job.job_id}`, { signal });
  }
  throw new Error("Photo analysis is taking longer than expected. Please try again later.");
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
  const [name, setName] = useState(space?.profile.name ?? "My balcony");
  const [kind, setKind] = useState<Profile["kind"]>(
    space?.profile.kind ?? "balcony",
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
  const locationChanged =
    !!space &&
    !!location &&
    (Math.abs(location.latitude - space.profile.latitude) > 0.0001 ||
      Math.abs(location.longitude - space.profile.longitude) > 0.0001 ||
      location.timezone !== space.profile.timezone);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoViews, setPhotoViews] = useState<PhotoGeometry[]>(
    space?.profile.photo_views ?? [],
  );
  const [scanVersion, setScanVersion] = useState(0);
  const [sectors, setSectors] = useState<Sector[]>(
    space?.profile.sectors ?? [],
  );
  const [complete, setComplete] = useState(space?.profile.complete ?? false);
  const [windowHeading, setWindowHeading] = useState("");
  const [windowWidth, setWindowWidth] = useState(60);
  const [windowLower, setWindowLower] = useState(0);
  const [windowUpper, setWindowUpper] = useState(45);
  const [notes, setNotes] = useState(space?.profile.notes ?? "");
  const [needsPhoto, setNeedsPhoto] = useState(
    !space || space.profile.source === "manual",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const draftKey = `dhoop_photo_draft_${space?.id ?? "new"}`;
  const analysisController = useRef<AbortController | null>(null);

  function applyAnalysis(result: Photo, geometries: PhotoGeometry[]) {
    setPhoto(result);
    setPhotoViews(geometries);
    setSectors(result.suggested_sectors);
    setComplete(false);
    setNotes([result.description, result.visible_sky, ...result.obstacles].join(". ").slice(0, 1000));
    setNeedsPhoto(false);
    advance(2);
  }

  useEffect(() => {
    let draft: AnalysisDraft | null = null;
    try {
      draft = JSON.parse(sessionStorage.getItem(draftKey) || "null");
    } catch {
      sessionStorage.removeItem(draftKey);
    }
    if (draft) {
      const pending = draft;
      const controller = new AbortController();
      analysisController.current = controller;
      setBusy(true);
      void (async () => {
        try {
          const job = await request<AnalysisJob>(`/exposure/jobs/${pending.jobId}`, { signal: controller.signal });
          setName(pending.name);
          setKind(pending.kind);
          setLocation(pending.location);
          setCompleted(2);
          setStep(2);
          applyAnalysis(await waitForPhoto(job, controller.signal), pending.geometries);
        } catch (error) {
          if (!controller.signal.aborted) {
            setError((error as Error).message);
            sessionStorage.removeItem(draftKey);
          }
        } finally {
          if (!controller.signal.aborted) setBusy(false);
        }
      })();
    }
    return () => analysisController.current?.abort();
  }, [draftKey]);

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

  function resetPhoto() {
    sessionStorage.removeItem(draftKey);
    setPhoto(null);
    setPhotoViews([]);
    setScanVersion((version) => version + 1);
    setSectors([]);
    setComplete(false);
    setNotes("");
    setNeedsPhoto(true);
    setCompleted((current) => Math.min(current, 2));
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

  async function analyze(views: CapturedView[]): Promise<boolean> {
    if (views.length !== 4 || !location) return false;
    setBusy(true);
    setError("");
    const controller = new AbortController();
    analysisController.current = controller;
    try {
      const body = new FormData();
      const geometries = views.map((view) => view.geometry);
      views.forEach((view, index) =>
        body.append("images", view.image, "view-" + (index + 1) + ".jpg"),
      );
      body.append("consent", "true");
      body.append("geometry", JSON.stringify(geometries));
      const response = await request<Photo | AnalysisJob>("/exposure/analyze-views", {
        method: "POST",
        body,
        signal: controller.signal,
      });
      if ("job_id" in response) {
        sessionStorage.setItem(draftKey, JSON.stringify({ jobId: response.job_id, name, kind, location, geometries }));
      }
      const result = "job_id" in response ? await waitForPhoto(response, controller.signal) : response;
      applyAnalysis(result, geometries);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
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
      if (locating || (!location && !detected)) return;
      if (detected) {
        setLocation(detected);
        setDetected(null);
        if (!space) resetPhoto();
        advance(1);
        return;
      }
      if (
        !location ||
        Number.isNaN(location.latitude) ||
        location.latitude < -90 ||
        location.latitude > 90 ||
        Number.isNaN(location.longitude) ||
        location.longitude < -180 ||
        location.longitude > 180 ||
        !location.timezone.trim()
      ) {
        setError(
          "Enter valid latitude (-90 to 90), longitude (-180 to 180), and timezone.",
        );
        return;
      }
      advance(1);
      return;
    }
    if (step === 2) {
      if (!needsPhoto) advance(2);
      return;
    }
    if (!name.trim() || !location || needsPhoto || detected || locating) {
      setError("Confirm your location and analyze all four views first.");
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
        source: photo
          ? "photo-assisted"
          : (space?.profile.source ?? "photo-assisted"),
        photo_heading: photo ? null : space?.profile.photo_heading,
        photo_pitch: photo ? null : space?.profile.photo_pitch,
        photo_fov: photo ? null : space?.profile.photo_fov,
        photo_views: photoViews,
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
    (step === 1 && (locating || (!location && !detected))) ||
    (step === 2 && needsPhoto) ||
    (step === 3 && (!location || needsPhoto || !!detected || !name.trim()));
  const nextLabel =
    step === 1 && detected
      ? "Confirm location & continue"
      : step === 2 && needsPhoto
        ? "Analyze four views first"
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
          <h2>{space ? "Edit your space" : "Where do you enjoy the sun?"}</h2>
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
                    aria-label={`Step ${index + 1}, ${label}${index < completed ? ", completed" : ""}`}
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
                Choose an easy-to-recognize name for your spot.
              </p>
              <p className="setup-required-note">
                <span className="required-marker">*</span> Required fields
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
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!e.target.value.trim()) setCompleted(0);
                    }}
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
                    <option value="balcony">Balcony</option>
                    <option value="rooftop">Rooftop</option>
                    <option value="terrace">Terrace</option>
                    <option value="courtyard">Courtyard</option>
                    <option value="room">Room with a window</option>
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
                <MapPin size={19} /> Confirm your location{" "}
                <span className="required-marker" aria-hidden="true">
                  *
                </span>
              </h3>
              <p className="field-help">
                Stand where you want to use the sunlight.
              </p>
              <p className="field-help">
                Use a phone for the most accurate location and compass-guided
                scan. On a PC, location may be approximate and most PCs lack a
                compass. Confirm your actual location, then use a movable camera
                or upload four directional photos. You can view forecasts and
                manage tasks on either device after saving your space.
              </p>
              <p role="status" className="field-help">
                {detected
                  ? "New location detected. Confirm to replace the current location or keep the saved values."
                  : location
                    ? space
                      ? locationChanged
                        ? "Location updated (not saved yet). Re-scan in the next step if your surroundings changed."
                        : "Saved location loaded. Keep it or update below."
                      : "Location confirmed"
                    : "No location selected"}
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
                    <span>
                      Latitude{" "}
                      <span className="required-marker" aria-hidden="true">
                        *
                      </span>
                    </span>
                    <input
                      type="number"
                      required
                      min={-90}
                      max={90}
                      step="any"
                      value={Number.isNaN(location.latitude) ? "" : location.latitude}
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
                    <span>
                      Longitude{" "}
                      <span className="required-marker" aria-hidden="true">
                        *
                      </span>
                    </span>
                    <input
                      type="number"
                      required
                      min={-180}
                      max={180}
                      step="any"
                      value={Number.isNaN(location.longitude) ? "" : location.longitude}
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
                    <span>
                      Timezone{" "}
                      <span className="required-marker" aria-hidden="true">
                        *
                      </span>
                    </span>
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
            </fieldset>
            <fieldset
              className="setup-panel"
              hidden={step !== 2}
              disabled={busy || step !== 2}
            >
              <h3 className="setup-panel-title" tabIndex={-1}>
                <Camera size={19} /> Scan your surroundings{" "}
                <span className="required-marker" aria-hidden="true">
                  *
                </span>
              </h3>
              {location &&
                (needsPhoto ? (
                  <SpaceCamera
                    key={scanVersion}
                    onAnalyze={analyze}
                    busy={busy}
                    visible={step === 2}
                  />
                ) : (
                  <>
                    <div className="setup-status">
                      <Check size={19} />
                      <div>
                        <strong>Photo analysis ready</strong>
                        <p className="field-help">
                          Continue to review your estimated sky exposure or scan
                          again.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      onClick={resetPhoto}
                    >
                      Scan again
                    </button>
                  </>
                ))}
            </fieldset>
            <fieldset
              className="setup-panel"
              hidden={step !== 3}
              disabled={busy || step !== 3}
            >
              <h3 className="setup-panel-title" tabIndex={-1}>
                <Check size={19} /> Review your space
              </h3>
              <div className="setup-review">
                <div>
                  <span>Space</span>
                  <strong>{name}</strong>
                  <small>{kind.charAt(0).toUpperCase() + kind.slice(1)}</small>
                </div>
                <div>
                  <span>Location</span>
                  <strong>
                    <Check size={15} /> {locationChanged ? "Updated" : "Confirmed"}
                  </strong>
                  {location &&
                    Number.isFinite(location.latitude) &&
                    Number.isFinite(location.longitude) && (
                      <small>
                        {location.latitude.toFixed(5)},{" "}
                        {location.longitude.toFixed(5)} · {location.timezone}
                      </small>
                    )}
                </div>
                <div>
                  <span>Exposure</span>
                  <strong>
                    <Check size={15} />{" "}
                    {photoViews.length === 4
                      ? "Four views analyzed"
                      : "Saved analysis"}
                  </strong>
                </div>
              </div>
              {photo && (
                <div className="photo-result" role="status">
                  <strong>Four-view location assessment</strong>
                  <p>{photo.description}</p>
                  <p>{photo.visible_sky}</p>
                  {photo.views
                    ?.slice()
                    .sort((a, b) => a.view - b.view)
                    .map((view) => (
                      <p key={view.view}>
                        <strong>
                          {["North", "East", "South", "West"][view.view - 1]}:
                        </strong>{" "}
                        {view.description}
                      </p>
                    ))}
                  {photo.obstacles.map((obstacle, i) => (
                    <p key={i}>{obstacle}</p>
                  ))}
                  {photo.questions.map((question, i) => (
                    <p key={i}>{question}</p>
                  ))}
                  <p>
                    {photo.suggested_sectors.length
                      ? "Sky openings estimated from all four views. Review them before saving."
                      : "No reliable sky openings detected. The forecast will retain a wide range of uncertainty."}
                  </p>
                  <p>
                    Camera view angles are approximate. Unseen directions stay
                    uncertain.
                  </p>
                </div>
              )}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  resetPhoto();
                  setStep(2);
                }}
              >
                Scan again
              </button>
              {!needsPhoto && (
                <>
                {kind === "room" && (
                  <div className="photo-result">
                    <strong>Confirm your room's window opening</strong>
                    <p>Stand at the spot where you want sunlight and face outdoors. Confirm the direction and the visible opening around the sun's path. Include nearby buildings and the window frame when estimating the angles.</p>
                    <div className="form-grid">
                      <label>
                        Window faces
                        <select value={windowHeading} onChange={(e) => setWindowHeading(e.target.value)}>
                          <option value="">Choose direction</option>
                          {["North", "North-east", "East", "South-east", "South", "South-west", "West", "North-west"].map((direction, index) => (
                            <option key={direction} value={index * 45}>{direction} ({index * 45}°)</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Visible horizontal width
                        <select value={windowWidth} onChange={(e) => setWindowWidth(Number(e.target.value))}>
                          <option value={30}>Narrow (30°)</option>
                          <option value={60}>Medium (60°)</option>
                          <option value={90}>Wide (90°)</option>
                          <option value={120}>Very wide (120°)</option>
                        </select>
                      </label>
                      <label>
                        Lowest visible sky angle (°)
                        <input type="number" min={0} max={89} value={windowLower} onChange={(e) => setWindowLower(e.target.valueAsNumber)} />
                      </label>
                      <label>
                        Highest visible sky angle (°)
                        <input type="number" min={1} max={90} value={windowUpper} onChange={(e) => setWindowUpper(e.target.valueAsNumber)} />
                      </label>
                    </div>
                    <p>These are adjustable estimates from your chosen spot. In winter a west-facing window often needs visibility towards the south-west to receive afternoon sun.</p>
                    <button type="button" className="secondary" disabled={windowHeading === "" || !Number.isFinite(windowLower) || !Number.isFinite(windowUpper) || windowLower < 0 || windowUpper > 90 || windowLower >= windowUpper} onClick={() => {
                      setSectors([{ heading: Number(windowHeading), width: windowWidth, min_elevation: windowLower, max_elevation: windowUpper }]);
                      setComplete(true);
                    }}>
                      Confirm as my only visible opening
                    </button>
                    {complete && sectors.length === 1 && <p role="status">Confirmed opening: {Math.round(sectors[0].heading)}° bearing, {sectors[0].width}° wide, {sectors[0].min_elevation}°–{sectors[0].max_elevation}° elevation.</p>}
                  </div>
                )}
                <details className="space-disclosure" open={kind === "room" ? true : undefined}>
                  <summary>
                    Review sky estimates <ChevronDown size={17} />
                  </summary>
                  <div className="disclosure-content">
                    {sectors.map((sector, i) => (
                      <fieldset className="space-sector" key={i}>
                        <legend>Sky opening {i + 1}</legend>
                        <div className="form-grid">
                          {(
                            [
                              [
                                "heading",
                                "Direction (° from north)",
                                359.99,
                                0,
                              ],
                              ["width", "Width (°)", 360, 0.01],
                              ["min_elevation", "Lower sky angle (°)", 90, 0],
                              ["max_elevation", "Upper sky angle (°)", 90, 0],
                            ] as const
                          ).map(([field, label, max, min]) => (
                            <label key={field}>
                              <span>
                                {label}{" "}
                                <span
                                  className="required-marker"
                                  aria-hidden="true"
                                >
                                  *
                                </span>
                              </span>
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
                            heading: photoViews[0]?.heading ?? 0,
                            width: 45,
                            min_elevation: 0,
                            max_elevation: 90,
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
                      I've checked all directions and know where the sky is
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
                </>
              )}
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
              {busy ? "Working..." : nextLabel}
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
