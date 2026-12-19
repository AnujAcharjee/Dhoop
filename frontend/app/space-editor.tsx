"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Camera,
  ChevronDown,
  Compass,
  MapPin,
  Plus,
  X,
} from "lucide-react";
import {
  request,
  type Photo,
  type Profile,
  type Sector,
  type Space,
} from "./api";

const directionNames = [
  "North",
  "North-east",
  "East",
  "South-east",
  "South",
  "South-west",
  "West",
  "North-west",
];
const openings = [
  { width: 45, label: "A narrow gap" },
  { width: 90, label: "A corner of the sky" },
  { width: 180, label: "Open on one side" },
  { width: 270, label: "Open on most sides" },
];
const shadeOptions = [
  { value: "clear", label: "Nothing in the way", min: 0, max: 90 },
  { value: "front", label: "Buildings or trees in front", min: 30, max: 90 },
  { value: "above", label: "Roof or balcony above", min: 0, max: 60 },
  { value: "both", label: "Both in front and above", min: 30, max: 60 },
];
const openSector: Sector = {
  heading: 0,
  width: 180,
  min_elevation: 0,
  max_elevation: 90,
};

function savedOpeningLabel(width: number) {
  const nearest = openings.reduce((closest, option) =>
    Math.abs(option.width - width) < Math.abs(closest.width - width)
      ? option
      : closest,
  );
  return `${nearest.label} (saved estimate)`;
}

function savedShadeLabel(sector: Sector) {
  if (sector.min_elevation > 0 && sector.max_elevation < 90)
    return "Shade in front and above (saved estimate)";
  if (sector.min_elevation > 0) return "Shade in front (saved estimate)";
  return "Shade above (saved estimate)";
}

export const blankProfile: Profile = {
  name: "My balcony",
  latitude: 22.5726,
  longitude: 88.3639,
  timezone: "Asia/Kolkata",
  kind: "balcony",
  sectors: [],
  complete: false,
  source: "manual",
  notes: "",
};

export function SpaceEditor({
  space,
  onSave,
  onClose,
}: {
  space?: Space;
  onSave: (profile: Profile) => Promise<void>;
  onClose: () => void;
}) {
  const [profile, setProfile] = useState<Profile>(
    () => space?.profile || { ...blankProfile },
  );
  const [located, setLocated] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [calibrated, setCalibrated] = useState(false);
  const [photoHeading, setPhotoHeading] = useState("");
  const [pitch, setPitch] = useState(0);
  const [fov, setFov] = useState(65);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const singleSector =
    profile.sectors.length === 1 ? profile.sectors[0] : undefined;
  const direction = singleSector
    ? singleSector.width === 360
      ? "all"
      : singleSector.heading % 45 === 0
        ? String(singleSector.heading)
        : "custom"
    : profile.sectors.length
      ? "custom"
      : profile.complete
        ? "blocked"
        : "unknown";
  const shade =
    singleSector &&
    shadeOptions.find(
      (option) =>
        option.min === singleSector.min_elevation &&
        option.max === singleSector.max_elevation,
    );
  const defaultLocation =
    !space &&
    profile.latitude === blankProfile.latitude &&
    profile.longitude === blankProfile.longitude;

  function chooseDirection(value: string) {
    setProfile((p) => {
      if (value === "unknown" || value === "blocked") {
        return {
          ...p,
          sectors: [],
          complete: value === "blocked",
          source: "manual",
        };
      }
      const previous = p.sectors.length === 1 ? p.sectors[0] : openSector;
      const sector = {
        ...previous,
        heading: value === "all" ? previous.heading : Number(value),
        width:
          value === "all" ? 360 : previous.width === 360 ? 180 : previous.width,
      };
      return {
        ...p,
        sectors: [sector],
        complete: value === "all",
        source: "manual",
      };
    });
  }

  function updateSector(index: number, values: Partial<Sector>) {
    setProfile((p) => ({
      ...p,
      sectors: p.sectors.map((sector, i) =>
        i === index ? { ...sector, ...values } : sector,
      ),
      complete:
        values.heading !== undefined || values.width !== undefined
          ? false
          : p.complete,
    }));
  }

  function locate() {
    setError("");
    if (!navigator.geolocation) {
      setError(
        "Location unavailable. You can enter it under Location details.",
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setProfile((p) => ({
          ...p,
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }));
        setLocated(true);
      },
      () =>
        setError(
          "Couldn't get your location. Allow location access or use Location details.",
        ),
    );
  }

  async function analyze() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.append("image", file);
      body.append("consent", String(consent));
      if (calibrated) {
        const heading = Number(photoHeading);
        if (
          !photoHeading ||
          heading < 0 ||
          heading >= 360 ||
          pitch < -80 ||
          pitch > 80 ||
          fov < 20 ||
          fov > 120
        ) {
          throw new Error(
            "Check the camera measurements or turn them off to analyze the photo.",
          );
        }
        body.append("heading", photoHeading);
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
    setError("");
    if (
      profile.sectors.some(
        (sector) => sector.heading >= 360 || sector.width <= 0,
      )
    ) {
      setError(
        "Check the direction and width in Advanced sky details. Use a direction below 360° and a width greater than 0°.",
      );
      return;
    }
    if (
      profile.sectors.some(
        (sector) => sector.min_elevation >= sector.max_elevation,
      )
    ) {
      setError(
        "Check the lower and upper sky angles in Advanced sky details. The lower angle must be smaller.",
      );
      return;
    }
    setBusy(true);
    try {
      await onSave(profile);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <section
        className="editor space-editor"
        role="dialog"
        aria-modal="true"
        aria-label={space ? "Edit your space" : "Add a space"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="editor-heading">
          <div>
            <h2>{space ? "Edit your space" : "Where do you enjoy the sun?"}</h2>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={21} />
          </button>
        </div>
        <form
          id="space-editor-form"
          className="editor-form"
          onSubmit={save}
          onInvalidCapture={(event) => {
            let details = (event.target as HTMLElement).closest("details");
            while (details) {
              details.open = true;
              details = details.parentElement?.closest("details") ?? null;
            }
          }}
        >
          <div className="form-grid">
            <label>
              Space name
              <input
                required
                maxLength={80}
                value={profile.name}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, name: e.target.value }))
                }
              />
            </label>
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
          </div>

          <div className="space-editor-group">
            <div className="space-location">
              <div>
                <h3>
                  <MapPin size={17} /> Location
                </h3>
                <p role="status">
                  {located
                    ? "Current location selected"
                    : defaultLocation
                      ? "Kolkata (default location)"
                      : space
                        ? "Saved location"
                        : "Location entered manually"}
                </p>
              </div>
              <button type="button" className="secondary" onClick={locate}>
                Use my location
              </button>
            </div>
            <details className="space-disclosure location-disclosure">
              <summary>
                Location details <ChevronDown size={16} />
              </summary>
              <div className="disclosure-content">
                <div className="form-grid">
                  <label>
                    Latitude
                    <input
                      type="number"
                      min={-90}
                      max={90}
                      step="any"
                      required
                      value={profile.latitude}
                      onChange={(e) => {
                        setLocated(false);
                        setProfile((p) => ({
                          ...p,
                          latitude: Number(e.target.value),
                        }));
                      }}
                    />
                  </label>
                  <label>
                    Longitude
                    <input
                      type="number"
                      min={-180}
                      max={180}
                      step="any"
                      required
                      value={profile.longitude}
                      onChange={(e) => {
                        setLocated(false);
                        setProfile((p) => ({
                          ...p,
                          longitude: Number(e.target.value),
                        }));
                      }}
                    />
                  </label>
                </div>
                <label>
                  Timezone
                  <input
                    required
                    value={profile.timezone}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, timezone: e.target.value }))
                    }
                  />
                </label>
              </div>
            </details>
          </div>

          <div className="space-editor-group">
            <h3>
              <Compass size={17} /> Sunlight at your spot
            </h3>
            <label>
              Which way is the sky open?
              <select
                value={direction}
                onChange={(e) => chooseDirection(e.target.value)}
              >
                <option value="unknown">I'm not sure</option>
                <option value="all">Open all around</option>
                {directionNames.map((name, i) => (
                  <option key={name} value={i * 45}>
                    {name}
                    {name === "East"
                      ? " (sunrise)"
                      : name === "West"
                        ? " (sunset)"
                        : ""}
                  </option>
                ))}
                <option value="blocked">Completely blocked</option>
                {direction === "custom" && (
                  <option value="custom" disabled>
                    {singleSector
                      ? `${directionNames[Math.round(singleSector.heading / 45) % 8]} (saved estimate)`
                      : "Several openings (saved details)"}
                  </option>
                )}
              </select>
              <span className="field-help">
                Face the open sky from your spot. Your phone's compass can help.
              </span>
            </label>
            {singleSector && (
              <div className="form-grid sky-choices">
                {singleSector.width !== 360 && (
                  <label>
                    How much sky can you see?
                    <select
                      value={singleSector.width}
                      onChange={(e) =>
                        updateSector(0, { width: Number(e.target.value) })
                      }
                    >
                      {openings.map((option) => (
                        <option key={option.width} value={option.width}>
                          {option.label}
                        </option>
                      ))}
                      {!openings.some(
                        (option) => option.width === singleSector.width,
                      ) && (
                        <option value={singleSector.width} disabled>
                          {savedOpeningLabel(singleSector.width)}
                        </option>
                      )}
                    </select>
                  </label>
                )}
                <label>
                  What blocks the sun?
                  <select
                    value={shade?.value || "custom"}
                    onChange={(e) => {
                      const option = shadeOptions.find(
                        (item) => item.value === e.target.value,
                      );
                      if (option)
                        updateSector(0, {
                          min_elevation: option.min,
                          max_elevation: option.max,
                        });
                    }}
                  >
                    {shadeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                    {!shade && (
                      <option value="custom" disabled>
                        {savedShadeLabel(singleSector)}
                      </option>
                    )}
                  </select>
                </label>
                <p className="field-help">
                  These choices give Dhoop a rough estimate of shade.
                </p>
              </div>
            )}
            {profile.sectors.length > 1 && (
              <p className="field-help">
                Your saved view has multiple openings. Refine them in Advanced
                sky details, or choose a new direction to replace them.
              </p>
            )}
            {direction === "unknown" && (
              <p className="field-help">
                You can save now and refine this later. Your forecast will have
                a wider range of possible sunlight.
              </p>
            )}
            {profile.sectors.length > 0 && (
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={profile.complete}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, complete: e.target.checked }))
                  }
                />
                <span>
                  I've checked all directions and know where the sky is blocked.
                </span>
              </label>
            )}
          </div>

          <details className="space-disclosure">
            <summary>
              <span>
                <Camera size={18} /> Add a photo <small>Optional</small>
              </span>
              <ChevronDown size={17} />
            </summary>
            <div className="disclosure-content">
              <p className="field-help">
                Take a photo looking out from your spot, including nearby
                buildings, trees and any roof above you.
              </p>
              <label>
                Photo of your space
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] || null);
                    setPhoto(null);
                  }}
                />
              </label>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>I agree to send this photo to Gemini for analysis.</span>
              </label>
              <details className="space-disclosure location-disclosure">
                <summary>
                  Camera measurements (optional) <ChevronDown size={16} />
                </summary>
                <div className="disclosure-content">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={calibrated}
                      onChange={(e) => setCalibrated(e.target.checked)}
                    />
                    I know the camera direction, tilt and field of view (with
                    the camera held level side to side).
                  </label>
                  {calibrated && (
                    <>
                      <label>
                        Camera heading (degrees from north)
                        <input
                          type="number"
                          min={0}
                          max={359.99}
                          step="any"
                          value={photoHeading}
                          placeholder="0–359"
                          onChange={(e) => setPhotoHeading(e.target.value)}
                        />
                      </label>
                      <div className="form-grid">
                        <label>
                          Camera tilt (°)
                          <input
                            type="number"
                            min={-80}
                            max={80}
                            step="any"
                            value={pitch}
                            onChange={(e) => setPitch(Number(e.target.value))}
                          />
                        </label>
                        <label>
                          Horizontal view angle (°)
                          <input
                            type="number"
                            min={20}
                            max={120}
                            step="any"
                            value={fov}
                            onChange={(e) => setFov(Number(e.target.value))}
                          />
                        </label>
                      </div>
                    </>
                  )}
                </div>
              </details>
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
                  <strong>What Dhoop noticed</strong>
                  <p>{photo.description}</p>
                  <p>{photo.visible_sky}</p>
                  {photo.questions.map((question) => (
                    <p key={question}>{question}</p>
                  ))}
                  {photo.suggested_sectors.length > 0 && (
                    <>
                      <p>
                        Dhoop found {photo.suggested_sectors.length} sky
                        openings. You can refine them in Advanced sky details
                        before saving. Areas outside the photo stay uncertain.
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
                        Use photo estimates
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </details>

          <details className="space-disclosure">
            <summary>
              <span>
                Advanced sky details <small>Optional</small>
              </span>
              <ChevronDown size={17} />
            </summary>
            <div className="disclosure-content">
              <p className="field-help">
                Refine the visible sky angles if you know them. You can leave
                the simple estimates as they are.
              </p>
              {profile.sectors.map((sector, i) => (
                <fieldset className="space-sector" key={i}>
                  <legend>Sky opening {i + 1}</legend>
                  <div className="form-grid">
                    <label>
                      Direction (° from north)
                      <input
                        type="number"
                        min={0}
                        max={360}
                        step="any"
                        value={sector.heading}
                        onChange={(e) =>
                          updateSector(i, { heading: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Width (°)
                      <input
                        type="number"
                        min={0}
                        max={360}
                        step="any"
                        value={sector.width}
                        onChange={(e) =>
                          updateSector(i, { width: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      Lower sky angle (°)
                      <input
                        type="number"
                        min={0}
                        max={90}
                        step="any"
                        value={sector.min_elevation}
                        onChange={(e) =>
                          updateSector(i, {
                            min_elevation: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Upper sky angle (°)
                      <input
                        type="number"
                        min={0}
                        max={90}
                        step="any"
                        value={sector.max_elevation}
                        onChange={(e) =>
                          updateSector(i, {
                            max_elevation: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setProfile((p) => ({
                        ...p,
                        sectors: p.sectors.filter((_, index) => index !== i),
                        complete: false,
                      }))
                    }
                  >
                    Remove opening
                  </button>
                </fieldset>
              ))}
              <button
                type="button"
                className="text-button"
                disabled={profile.sectors.length >= 36}
                onClick={() =>
                  setProfile((p) => ({
                    ...p,
                    sectors: [...p.sectors, { ...openSector, width: 45 }],
                    complete: false,
                  }))
                }
              >
                <Plus size={16} /> Add sky opening
              </button>
              <label>
                Notes about shade (optional)
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={profile.notes}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="Nearby buildings, trees, awning…"
                />
              </label>
            </div>
          </details>
        </form>
        <div className="space-editor-actions">
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            form="space-editor-form"
            type="submit"
            className="primary"
            disabled={busy}
          >
            {busy ? "Working…" : "Save my space"}
            <ArrowRight size={18} />
          </button>
        </div>
      </section>
    </div>
  );
}
