import { useCallback } from "react";
import { type CropResult, eyeHeightFromBottom, outsideEyeBand } from "../core/geometry";
import { headRange, printTile, usPassportPrint } from "../profiles/usPassportPrint";
import type { PhotoSession } from "../session/PhotoSession";
import type { Framing, Review } from "../session/Review";

const { width, height } = printTile;
const { preferences } = usPassportPrint;
const { eyeHeightFromBottom: band } = preferences;

function outsideBand({ projection }: Review) {
  return outsideEyeBand(eyeHeightFromBottom(projection.output));
}

export function Guides({ review }: { review: Review }) {
  const { crown, chin, leftEye, rightEye } = review.projection.output;
  const margin = preferences.minHeadroom * height;
  return (
    <svg className="guides" aria-hidden="true" viewBox={`0 0 ${width} ${height}`}>
      <rect
        className={outsideBand(review) ? "amber" : "green"}
        y={(1 - band.max) * height}
        width={width}
        height={(band.max - band.min) * height}
      />
      <path strokeDasharray="9 7" d={`M${width / 2} 0v${height} M0 ${margin}h${width}`} />
      <path d={`M0 ${crown.y}h${width} M0 ${chin.y}h${width}`} />
      <path d={`M${leftEye.x} ${leftEye.y}L${rightEye.x} ${rightEye.y}`} />
      <circle cx={leftEye.x} cy={leftEye.y} r="6" />
      <circle cx={rightEye.x} cy={rightEye.y} r="6" />
      <circle cx={crown.x} cy={crown.y} r="6" />
      <circle cx={chin.x} cy={chin.y} r="6" />
    </svg>
  );
}

const position = [-300, 300, 3] as const;
const controls = [
  ["horizontal", "Horizontal", "px", ...position, "Move left", "Move right"],
  ["vertical", "Vertical", "px", ...position, "Move up", "Move down"],
  ["zoom", "Zoom", "%", 50, 250, 1, "Zoom out", "Zoom in"],
  ["rotation", "Rotate", "°", -45, 45, 0.5, "Rotate left", "Rotate right"],
] as const;

function offset(start: number, delta: number) {
  const [min, max, step] = position;
  return Math.max(min, Math.min(max, start + Math.round(delta / step) * step));
}

export function useFramingDrag(session?: PhotoSession) {
  return useCallback(
    (frame: HTMLDivElement | null) => {
      if (!frame || !session) return;
      const main = frame.closest("main");
      const releaseHeight = () => main?.style.removeProperty("min-height");
      let stop: (() => void) | undefined;
      const down = (start: PointerEvent) => {
        if (stop || !start.isPrimary || start.button !== 0) return;
        let current = session.snapshot().photo;
        if (!current?.review) return;
        const { framing } = current.review;
        const { pointerId } = start;
        // Losing the measurements must not clamp a scrolled page back to the top.
        if (main && window.scrollY > 0) {
          main.style.minHeight = `${main.getBoundingClientRect().height}px`;
          window.addEventListener("resize", releaseHeight, { once: true });
        }
        const box = frame.getBoundingClientRect();
        frame.setPointerCapture(pointerId);
        const controller = new AbortController();
        const { signal } = controller;
        let moved = false;
        const finish = () => {
          stop = undefined;
          controller.abort();
          if (frame.hasPointerCapture(pointerId)) frame.releasePointerCapture(pointerId);
          if (moved && current && session.isCurrent(current)) session.finishAdjustment();
        };
        stop = finish;
        const pointer = (event: PointerEvent) => {
          if (event.pointerId !== pointerId) return;
          if (event.type !== "pointermove" && event.type !== "pointerup") return finish();
          if (!current || !session.isCurrent(current)) return finish();
          const dx = event.clientX - start.clientX;
          const dy = event.clientY - start.clientY;
          // Ignore tap jitter, but allow an established drag to return exactly to its origin.
          if (moved || Math.hypot(dx, dy) >= 4) {
            moved = true;
            session.adjust(
              {
                horizontal: offset(framing.horizontal, (dx * width) / box.width),
                vertical: offset(framing.vertical, (dy * height) / box.height),
              },
              "preview",
            );
            current = session.snapshot().photo;
          }
          if (event.type === "pointerup") finish();
        };
        frame.addEventListener("pointermove", pointer, { signal });
        frame.addEventListener("pointerup", pointer, { signal });
        frame.addEventListener("pointercancel", pointer, { signal });
        frame.addEventListener("lostpointercapture", pointer, { signal });
        document.addEventListener("pointerdown", finish, { signal, capture: true });
        window.addEventListener("resize", finish, { signal });
        window.addEventListener("blur", finish, { signal });
      };
      frame.addEventListener("pointerdown", down);
      return () => {
        frame.removeEventListener("pointerdown", down);
        window.removeEventListener("resize", releaseHeight);
        releaseHeight();
        stop?.();
      };
    },
    [session],
  );
}

export function Adjust({ framing, session }: { framing: Framing; session: PhotoSession }) {
  return (
    <fieldset className="adjustments">
      <legend className="visually-hidden">Adjust framing</legend>
      {controls.map(([key, label, unit, min, max, step, minus, plus]) => {
        const value = framing[key];
        const adjust = (next: number) => session.adjust({ [key]: next });
        return (
          <div key={key} className="adjustment">
            <label htmlFor={key}>
              {label}{" "}
              <b aria-hidden="true">
                {value}
                {unit}
              </b>
            </label>
            <button
              type="button"
              aria-label={minus}
              disabled={value <= min}
              onClick={() => adjust(value - step)}
            >
              −
            </button>
            <input
              type="range"
              id={key}
              min={min}
              max={max}
              step={step}
              value={value}
              aria-valuetext={`${value}${unit}`}
              onChange={(event) => adjust(event.currentTarget.valueAsNumber)}
            />
            <button
              type="button"
              aria-label={plus}
              disabled={value >= max}
              onClick={() => adjust(value + step)}
            >
              +
            </button>
          </div>
        );
      })}
      <button type="button" className="secondary" onClick={() => session.adjust()}>
        Reset framing
      </button>
    </fieldset>
  );
}

function CropValues({ crop }: { crop: CropResult }) {
  if (!crop.ok) return <p>Other measurements unavailable until all four points and corners fit.</p>;
  const m = crop.measurements;
  const percent = (value: number) => `${((100 * value) / height).toFixed(1)}%`;
  const headWarning = crop.findings.some(({ code }) => code === "head-size");
  return (
    <dl aria-live="polite" aria-atomic="true">
      <dt>Head height</dt>
      <dd>
        {(m.headHeight / preferences.pixelsPerInch).toFixed(3)} in ·{" "}
        {headWarning ? "Out of range" : "In range"}
      </dd>
      <dt>Above crown</dt>
      <dd>{percent(m.headroom)}</dd>
      <dt>From center</dt>
      <dd>
        {Math.abs(m.horizontalOffset).toFixed(1)} px{" "}
        {m.horizontalOffset < 0 ? "left" : m.horizontalOffset > 0 ? "right" : ""}
      </dd>
      <dt>Eye tilt</dt>
      <dd>{m.rollDegrees.toFixed(1)}°</dd>
      <dt>Source width</dt>
      <dd>{m.sourceWidth.toFixed(1)} px</dd>
      <dt>Eyes from bottom</dt>
      <dd>{percent(m.eyeHeightFromBottom)}</dd>
    </dl>
  );
}

export function Measurements({ review }: { review: Review }) {
  const { crop, pixels } = review;
  const outside = outsideBand(review);
  return (
    <div className="measurements">
      <CropValues crop={crop} />
      <p className={outside ? "amber" : "green"} aria-live="polite" aria-atomic="true">
        Eye band: {outside ? "Out of range" : "In range"}
      </p>
      <p>
        The required head height is {headRange}. Other limits are PicProper guidance. The{" "}
        {band.min * 100}–{band.max * 100}% eye band is a tip, not a passport rule.
        {crop.ok && " Values shown are rounded."}
      </p>
      <p>
        {pixels
          ? "Checked: all points inside, full coverage and opaque pixels."
          : "Pixel checks not verified."}
      </p>
      <p>
        {review.checks
          ? "Not checked: sharpness, head turns, expression, glasses, obstructions or likeness."
          : "Not checked: sharpness, lighting, background, other people, head turns, expression, glasses, obstructions or likeness."}
      </p>
    </div>
  );
}
