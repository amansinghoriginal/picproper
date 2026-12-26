import { type RefObject, useCallback } from "react";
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
const zoomRange = [50, 250, 1] as const;
const controls = [
  ["horizontal", "Horizontal", "px", ...position, "Move left", "Move right"],
  ["vertical", "Vertical", "px", ...position, "Move up", "Move down"],
  ["zoom", "Zoom", "%", ...zoomRange, "Zoom out", "Zoom in"],
  ["rotation", "Rotate", "°", -45, 45, 0.5, "Rotate left", "Rotate right"],
] as const;

function snap(value: number, [min, max, step]: readonly [number, number, number]) {
  return Math.max(min, Math.min(max, Math.round(value / step) * step));
}

// Midpoint in tile pixels from the crop center, even when a finger is on the mat.
function grip(box: DOMRect, first: PointerEvent, second = first) {
  return {
    first,
    second,
    x: (((first.clientX + second.clientX) / 2 - box.left) / box.width - 0.5) * width,
    y: (((first.clientY + second.clientY) / 2 - box.top) / box.height - 0.5) * height,
    span: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
  };
}

export function useFramingDrag(square: RefObject<HTMLElement | null>, session?: PhotoSession) {
  return useCallback(
    (mat: HTMLDivElement | null) => {
      if (!mat || !session) return;
      const main = mat.closest("main");
      const releaseHeight = () => main?.style.removeProperty("min-height");
      let stop: (() => void) | undefined;
      const down = (start: PointerEvent) => {
        if (stop || !start.isPrimary || start.button !== 0) return;
        let current = session.snapshot().photo;
        const box = square.current?.getBoundingClientRect();
        if (!current?.review || !box) return;
        let { framing } = current.review;
        let first = start;
        let second: PointerEvent | undefined;
        let origin = grip(box, first);
        // Losing the measurements must not clamp a scrolled page back to the top.
        if (main && window.scrollY > 0) {
          main.style.minHeight = `${main.getBoundingClientRect().height}px`;
          window.addEventListener("resize", releaseHeight, { once: true });
        }
        mat.setPointerCapture(start.pointerId);
        mat.setAttribute("data-dragging", "");
        const controller = new AbortController();
        const { signal } = controller;
        let moved = false;
        const finish = () => {
          stop = undefined;
          controller.abort();
          mat.removeAttribute("data-dragging");
          for (const point of [first, second]) {
            if (point && mat.hasPointerCapture(point.pointerId))
              mat.releasePointerCapture(point.pointerId);
          }
          if (moved && current && session.isCurrent(current)) session.finishAdjustment();
        };
        stop = finish;
        // A finger joining or leaving starts a new baseline, not a new render.
        const rebase = () => {
          if (!current?.review || !session.isCurrent(current)) return finish();
          origin = grip(box, first, second);
          framing = current.review.framing;
        };
        const join = (event: PointerEvent) => {
          if (
            first.pointerType !== "touch" ||
            event.pointerType !== "touch" ||
            !event.composedPath().includes(mat)
          )
            return finish();
          if (second) return;
          mat.setPointerCapture(event.pointerId);
          second = event;
          rebase();
        };
        const pointer = (event: PointerEvent) => {
          const isFirst = event.pointerId === first.pointerId;
          if (!isFirst && event.pointerId !== second?.pointerId) return;
          if (event.type !== "pointermove" && event.type !== "pointerup") return finish();
          if (!current || !session.isCurrent(current)) return finish();
          const from = isFirst ? origin.first : origin.second;
          if (isFirst) first = event;
          else second = event;
          // Ignore tap jitter, but allow an established drag to return exactly to its origin.
          if (
            moved ||
            Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) >= 4
          ) {
            moved = true;
            const at = grip(box, first, second);
            const zoom = origin.span
              ? snap((framing.zoom * at.span) / origin.span, zoomRange)
              : framing.zoom;
            // Keep the same photo point under the fingers using the actual, limited zoom.
            const scale = zoom / framing.zoom;
            session.adjust(
              {
                horizontal: snap(at.x - (origin.x - framing.horizontal) * scale, position),
                vertical: snap(at.y - (origin.y - framing.vertical) * scale, position),
                zoom,
              },
              "preview",
            );
            current = session.snapshot().photo;
          }
          if (event.type !== "pointerup") return;
          if (!second) return finish();
          if (isFirst) first = second;
          second = undefined;
          rebase();
        };
        mat.addEventListener("pointermove", pointer, { signal });
        mat.addEventListener("pointerup", pointer, { signal });
        mat.addEventListener("pointercancel", pointer, { signal });
        mat.addEventListener("lostpointercapture", pointer, { signal });
        document.addEventListener("pointerdown", join, { signal, capture: true });
        document.addEventListener("visibilitychange", finish, { signal });
        window.addEventListener("resize", finish, { signal });
        window.addEventListener("blur", finish, { signal });
      };
      // Chromium can treat a fast drag as a fling and consume the next toolbar tap.
      const preventFling = (event: TouchEvent) => {
        if (stop && event.cancelable) event.preventDefault();
      };
      mat.addEventListener("touchstart", preventFling, { passive: false });
      mat.addEventListener("pointerdown", down);
      return () => {
        mat.removeEventListener("touchstart", preventFling);
        mat.removeEventListener("pointerdown", down);
        window.removeEventListener("resize", releaseHeight);
        releaseHeight();
        stop?.();
      };
    },
    [square, session],
  );
}

export function Adjust({ framing, session }: { framing: Framing; session: PhotoSession }) {
  return (
    <fieldset className="adjustments">
      <legend className="visually-hidden">Adjust crop</legend>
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
