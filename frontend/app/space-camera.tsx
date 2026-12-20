"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Compass,
  ImagePlus,
  RotateCcw,
  Smartphone,
} from "lucide-react";
import type { PhotoGeometry } from "./api";

const targets = ["North", "East", "South", "West"];
const HEADING_ENTER_DEG = 30;
const HEADING_EXIT_DEG = 40;
const PITCH_MIN_ENTER = -15;
const PITCH_MAX_ENTER = 60;
const PITCH_MIN_EXIT = -25;
const PITCH_MAX_EXIT = 70;
const ALIGN_HOLD_MS = 1200;
const SMOOTHING_ALPHA = 0.2;
type Reading = Pick<PhotoGeometry, "heading" | "pitch">;
type ScanMode = "guided" | "manual" | "upload";
export type CapturedView = { image: Blob; geometry: PhotoGeometry };

function angleDiff(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

function readOrientation(event: DeviceOrientationEvent): Reading | null {
  const compass = event as DeviceOrientationEvent & {
    webkitCompassHeading?: number;
    webkitCompassAccuracy?: number;
  };
  if (event.beta === null || event.gamma === null || Math.abs(event.gamma) > 35)
    return null;
  const pitch = event.beta - 90;
  if (pitch < -80 || pitch > 80) return null;
  const heading = compass.webkitCompassHeading;
  if (
    typeof heading === "number" &&
    Number.isFinite(heading) &&
    heading >= 0 &&
    compass.webkitCompassAccuracy !== -1
  ) {
    return { heading: ((heading % 360) + 360) % 360, pitch };
  }
  if (!event.absolute || event.alpha === null) return null;
  return {
    heading: (((360 - event.alpha) % 360) + 360) % 360,
    pitch,
  };
}

export async function encodeImage(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<Blob> {
  if (!width || !height) throw new Error("The image is not ready. Try again.");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1024 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to capture the camera image.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.78),
  );
  if (!image || image.size > 750_000)
    throw new Error("Couldn't capture a small enough image. Try again.");
  return image;
}

export function SpaceCamera({
  onAnalyze,
  busy,
  visible = true,
}: {
  onAnalyze: (views: CapturedView[]) => Promise<boolean>;
  busy: boolean;
  visible?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const stopSensor = useRef<(() => void) | null>(null);
  const active = useRef(true);
  const cameraAttempt = useRef(0);
  const smoothed = useRef<Reading | null>(null);
  const alignedRef = useRef(false);
  const lastAlignedAt = useRef(0);
  const [views, setViews] = useState<CapturedView[]>([]);
  const [mode, setMode] = useState<ScanMode>("guided");
  const [consent, setConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [holdReady, setHoldReady] = useState(false);
  const [manual, setManual] = useState(false);
  const [sensorUnavailable, setSensorUnavailable] = useState(false);
  const [error, setError] = useState("");

  function stopCamera() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    stopSensor.current?.();
    stopSensor.current = null;
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      cameraAttempt.current += 1;
      stopCamera();
    };
  }, []);

  useEffect(() => {
    if (visible) return;
    cameraAttempt.current += 1;
    stopCamera();
    setCameraReady(false);
    setStarting(false);
    setReading(null);
    smoothed.current = null;
    alignedRef.current = false;
    lastAlignedAt.current = 0;
    setHoldReady(false);
  }, [visible]);

  async function startCamera() {
    const attempt = ++cameraAttempt.current;
    const isCurrent = () => active.current && cameraAttempt.current === attempt;
    setError("");
    setStarting(true);
    setReading(null);
    smoothed.current = null;
    alignedRef.current = false;
    lastAlignedAt.current = 0;
    setHoldReady(false);
    setManual(mode === "manual");
    setSensorUnavailable(false);
    stopCamera();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera access requires HTTPS or localhost and a supported browser.",
        );
      }
      const sensor = window.DeviceOrientationEvent as
        | (typeof DeviceOrientationEvent & {
            requestPermission?: () => Promise<string>;
          })
        | undefined;
      // Both permission requests originate from the Start camera button.
      const permission =
        mode === "manual"
          ? Promise.resolve("denied")
          : sensor?.requestPermission
            ? sensor.requestPermission().catch(() => "denied")
            : Promise.resolve(sensor ? "granted" : "denied");
      const camera = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      if (!isCurrent()) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = camera;
      if (!video.current) throw new Error("Camera preview is unavailable.");
      video.current.srcObject = camera;
      await video.current.play();
      if (!isCurrent()) return;
      setCameraReady(true);
      if (mode === "manual") return;
      const allowed = await permission;
      if (!isCurrent()) return;
      if (allowed !== "granted") {
        setSensorUnavailable(true);
        return;
      }
      if (!stream.current) return;
      let received = false;
      const update = (event: DeviceOrientationEvent) => {
        if (!event.absolute && !("webkitCompassHeading" in event)) return;
        const raw = readOrientation(event);
        if (!raw) return;
        received = true;
        setSensorUnavailable(false);
        const prev = smoothed.current;
        const next: Reading = prev
          ? {
              heading:
                (((prev.heading +
                  angleDiff(prev.heading, raw.heading) * SMOOTHING_ALPHA) %
                  360) +
                  360) %
                360,
              pitch: prev.pitch + (raw.pitch - prev.pitch) * SMOOTHING_ALPHA,
            }
          : raw;
        smoothed.current = next;
        setReading({
          heading: Math.round(next.heading) % 360,
          pitch: Math.round(next.pitch),
        });
      };
      window.addEventListener("deviceorientationabsolute", update);
      window.addEventListener("deviceorientation", update);
      const timer = window.setTimeout(() => {
        if (!received) setSensorUnavailable(true);
      }, 4000);
      stopSensor.current = () => {
        window.removeEventListener("deviceorientationabsolute", update);
        window.removeEventListener("deviceorientation", update);
        window.clearTimeout(timer);
      };
    } catch (err) {
      if (!isCurrent()) return;
      stopCamera();
      setCameraReady(false);
      setError(
        err instanceof Error ? err.message : "Couldn't access your camera.",
      );
    } finally {
      if (isCurrent()) setStarting(false);
    }
  }

  const index = views.length;
  const target = index * 90;
  const difference = reading ? angleDiff(reading.heading, target) : null;
  const absDiff = difference !== null ? Math.abs(difference) : null;
  const withinHeading =
    absDiff !== null &&
    absDiff <= (alignedRef.current ? HEADING_EXIT_DEG : HEADING_ENTER_DEG);
  const withinTilt =
    reading !== null &&
    reading.pitch >=
      (alignedRef.current ? PITCH_MIN_EXIT : PITCH_MIN_ENTER) &&
    reading.pitch <= (alignedRef.current ? PITCH_MAX_EXIT : PITCH_MAX_ENTER);
  const alignedNow = withinHeading && withinTilt;

  useEffect(() => {
    alignedRef.current = false;
    lastAlignedAt.current = 0;
    setHoldReady(false);
  }, [index]);

  useEffect(() => {
    if (manual || !cameraReady) {
      alignedRef.current = false;
      setHoldReady(false);
      return;
    }
    if (alignedNow) {
      alignedRef.current = true;
      lastAlignedAt.current = Date.now();
      setHoldReady(true);
      return;
    }
    alignedRef.current = false;
    const remaining = ALIGN_HOLD_MS - (Date.now() - lastAlignedAt.current);
    if (remaining <= 0) {
      setHoldReady(false);
      return;
    }
    const timer = window.setTimeout(() => setHoldReady(false), remaining);
    return () => window.clearTimeout(timer);
  }, [alignedNow, cameraReady, manual]);

  const aligned = withinHeading;
  const ready =
    cameraReady && (manual || (reading !== null && (alignedNow || holdReady)));

  async function capture() {
    if (!video.current || !ready || index >= 4 || capturing) return;
    setCapturing(true);
    setError("");
    try {
      const geometry: PhotoGeometry = {
        heading: manual ? target : reading!.heading,
        pitch: manual ? 15 : reading!.pitch,
        fov: 65,
        sensor_confirmed: !manual,
      };
      const image = await encodeImage(
        video.current,
        video.current.videoWidth,
        video.current.videoHeight,
      );
      if (!active.current) return;
      setViews((current) => [...current, { image, geometry }]);
      if (index === 3) {
        stopCamera();
        setCameraReady(false);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCapturing(false);
    }
  }

  async function upload(file: File | undefined) {
    if (!file || !consent || index >= 4 || capturing) return;
    setCapturing(true);
    setError("");
    try {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 25_000_000
      ) {
        throw new Error("Choose a JPEG, PNG or WebP image smaller than 25 MB.");
      }
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      try {
        if (bitmap.width * bitmap.height > 25_000_000)
          throw new Error("Choose an image smaller than 25 megapixels.");
        const image = await encodeImage(bitmap, bitmap.width, bitmap.height);
        if (!active.current) return;
        setViews((current) => [
          ...current,
          {
            image,
            geometry: {
              heading: target,
              pitch: 15,
              fov: 65,
              sensor_confirmed: false,
            },
          },
        ]);
      } finally {
        bitmap.close();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCapturing(false);
    }
  }

  function changeMode(next: ScanMode) {
    stopCamera();
    setCameraReady(false);
    setReading(null);
    smoothed.current = null;
    alignedRef.current = false;
    lastAlignedAt.current = 0;
    setHoldReady(false);
    setManual(next === "manual");
    setSensorUnavailable(false);
    setMode(next);
    setError("");
  }

  const guidance = manual
    ? (index ? "Turn towards " : "Face ") +
      targets[index] +
      " and aim a little above the horizon."
    : !reading
      ? "Hold the phone upright to get a compass reading."
      : ready
        ? "You're lined up. Capture this view."
        : !aligned
          ? "Turn " +
            (difference! > 0 ? "right" : "left") +
            " " +
            Math.round(Math.abs(difference!)) +
            "°"
          : reading.pitch < PITCH_MIN_ENTER
            ? "Aim a little higher"
            : "Lower the camera towards the horizon";

  return (
    <div className="space-scan">
      <p className="field-help">
        Stay in the same spot and turn in place. Capture the sky, nearby
        obstacles and overhead cover in all four directions.
      </p>
      {index < 4 && !cameraReady && !starting && (
        <div
          className="scan-methods"
          role="group"
          aria-label="Choose how to capture photos"
        >
          <button
            type="button"
            className="scan-method"
            aria-pressed={mode === "guided"}
            disabled={capturing || busy}
            onClick={() => changeMode("guided")}
          >
            <Smartphone size={20} />
            <span>
              <strong>Guided phone scan (recommended)</strong>
              <small>
                Use a phone with a rear camera and compass. Allow camera and
                motion/orientation permissions to get live turning arrows.
              </small>
            </span>
          </button>
          <button
            type="button"
            className="scan-method"
            aria-pressed={mode === "manual"}
            disabled={capturing || busy}
            onClick={() => changeMode("manual")}
          >
            <Camera size={20} />
            <span>
              <strong>Manual camera scan</strong>
              <small>
                Use a movable laptop webcam or a phone without compass access.
                Use a separate compass or known directions to confirm each view
                yourself.
              </small>
            </span>
          </button>
          <button
            type="button"
            className="scan-method"
            aria-pressed={mode === "upload"}
            disabled={capturing || busy}
            onClick={() => changeMode("upload")}
          >
            <ImagePlus size={20} />
            <span>
              <strong>Upload four photos</strong>
              <small>
                On a PC without a suitable camera, upload photos taken from your
                activity spot facing North, East, South and West. Know the
                direction of each photo.
              </small>
            </span>
          </button>
        </div>
      )}
      <div
        className="scan-progress"
        aria-label={index + " of 4 views captured"}
      >
        {targets.map((direction, i) => (
          <div
            key={direction}
            className={i < index ? "captured" : i === index ? "current" : ""}
          >
            {i < index ? <Check size={16} /> : <Compass size={16} />}
            <span>{direction}</span>
          </div>
        ))}
      </div>
      {index < 4 && (
        <>
          <div
            className="scan-preview"
            hidden={mode === "upload" || (!cameraReady && !starting)}
          >
            <video
              ref={video}
              playsInline
              muted
              autoPlay
              aria-label="Live camera view"
            />
            <div className="scan-overlay">
              <div className="scan-target">
                <Compass size={18} /> {targets[index]} · {target}°
                {!manual && ` (±${HEADING_ENTER_DEG}°)`}
              </div>
              <div className={"scan-reticle" + (ready ? " aligned" : "")}>
                {!manual && difference !== null && !aligned && !ready ? (
                  difference > 0 ? (
                    <ArrowRight size={44} />
                  ) : (
                    <ArrowLeft size={44} />
                  )
                ) : ready ? (
                  <Check size={36} />
                ) : (
                  <Compass size={36} />
                )}
              </div>
              <div className="scan-instruction" role="status">
                {starting ? "Opening camera…" : guidance}
                {reading && !manual && <small>Facing {reading.heading}°</small>}
              </div>
            </div>
          </div>
          {!cameraReady && !starting && (
            <>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span>
                  I agree to send the four photos to Gemini to evaluate this
                  location. Dhoop discards the images after processing.{" "}
                  <span className="required-marker" aria-hidden="true">
                    *
                  </span>
                </span>
              </label>
              {mode === "upload" ? (
                <div className="scan-upload">
                  <strong>
                    Photo {index + 1} of 4 · {targets[index]}
                  </strong>
                  <p className="field-help">
                    Choose a photo taken at the confirmed location, facing{" "}
                    {targets[index]} and aimed slightly above the horizon.
                    Include buildings, trees and the sky. Only upload when you
                    know it faces this direction.
                  </p>
                  <label>
                    <span>
                      Upload {targets[index]} view{" "}
                      <span className="required-marker" aria-hidden="true">
                        *
                      </span>
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={!consent || busy || capturing}
                      onChange={(event) => {
                        void upload(event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                  </label>
                  {capturing && (
                    <p role="status" className="field-help">
                      Preparing photo…
                    </p>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={!consent || busy || capturing}
                  onClick={() => void startCamera()}
                >
                  <Camera size={18} />{" "}
                  {index
                    ? "Resume camera"
                    : mode === "manual"
                      ? "Start manual camera"
                      : "Start guided camera"}
                </button>
              )}
            </>
          )}
          {cameraReady && (
            <>
              {sensorUnavailable && !manual && (
                <p className="field-help" role="status">
                  This device has no reliable compass reading. Continue by
                  confirming directions yourself, or upload four photos.
                </p>
              )}
              {!manual && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setManual(true);
                    setMode("manual");
                  }}
                >
                  Confirm directions myself
                </button>
              )}
              {manual && (
                <p className="field-help">
                  Use your own compass or known surroundings. Face{" "}
                  {targets[index]}, keep the camera level side to side and aim
                  slightly above the horizon.
                </p>
              )}
              <button
                type="button"
                className="primary"
                disabled={!ready || capturing || busy}
                onClick={() => void capture()}
              >
                <Camera size={18} />{" "}
                {manual ? "Confirm and capture " : "Capture "}
                {targets[index]}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={capturing || starting || busy}
                onClick={() => changeMode("upload")}
              >
                <ImagePlus size={16} /> Switch to photo upload
              </button>
              <button
                type="button"
                className="text-button"
                disabled={capturing || starting || busy}
                onClick={() => changeMode(mode)}
              >
                <RotateCcw size={16} /> Change capture method
              </button>
            </>
          )}
        </>
      )}
      {index > 0 && !busy && (
        <button
          type="button"
          className="text-button"
          disabled={capturing || starting}
          onClick={() => setViews((current) => current.slice(0, -1))}
        >
          <RotateCcw size={16} /> Retake {targets[index - 1]}
        </button>
      )}
      {index === 4 && (
        <>
          <p role="status" className="field-help">
            All four directions captured. Dhoop will evaluate them together.
          </p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (await onAnalyze(views)) setViews([]);
            }}
          >
            {busy ? "Analyzing four views…" : "Analyze all four views"}
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
