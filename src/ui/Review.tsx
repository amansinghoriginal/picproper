import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { type Age, printTile, reviewPrompts, usPassportPrint } from "../profiles/usPassportPrint";
import type { Photo, PhotoSession } from "../session/PhotoSession";
import { type Review as ReviewState, reviewWarnings } from "../session/Review";
import { Adjust, Guides, Measurements, useFramingDrag } from "./Framing";
import { watchWorkspace } from "./focus";
import { Pan } from "./Pan";
import "./review.css";

const fullSize = "View full size";
const fitCrop = "Back to crop";

function problem({ crop, error }: ReviewState) {
  if (error) return error;
  if (crop.ok) return;
  if (crop.findings.some(({ code }) => code === "coverage")) {
    return "The photo doesn’t fill the square. Zoom in or reset framing.";
  }
  if (crop.findings.some(({ code }) => code === "off-crop")) {
    return "A marked point is outside the square. Move the photo or zoom out.";
  }
  return "Move the photo back into the square or reset framing.";
}

function EditingPreview({ photo, review }: { photo: Photo; review: ReviewState }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { preview, width, height } = photo;
  const { forward } = review.projection;
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.setTransform(forward);
    // Expand both rounded preview dimensions to source coordinates before transforming.
    context.drawImage(preview, 0, 0, width, height);
    return () => {
      context.resetTransform();
      context.clearRect(0, 0, printTile.width, printTile.height);
    };
  }, [preview, width, height, forward]);
  return (
    <canvas
      className="editing-preview"
      ref={canvas}
      width={printTile.width}
      height={printTile.height}
    />
  );
}

function CropView({
  photo,
  review,
  guides,
  inspect,
  drag,
  viewport,
}: {
  photo: Photo;
  review: ReviewState;
  guides: boolean;
  inspect: boolean;
  drag?: PhotoSession;
  viewport: RefObject<HTMLElement | null>;
}) {
  const frame = useFramingDrag(drag);
  const holder = useRef<HTMLDivElement>(null);
  const canvas = review.pixels?.canvas;
  useLayoutEffect(() => {
    if (!canvas) return;
    holder.current?.replaceChildren(canvas);
    return () => canvas.remove();
  }, [canvas]);
  return (
    <div className="mat">
      <section
        ref={viewport}
        className={`crop-viewport${inspect ? " exact" : ""}`}
        aria-label={inspect ? "Full-size preview" : "Crop preview"}
        aria-describedby={inspect ? "inspection-note" : undefined}
        tabIndex={inspect ? 0 : undefined}
        onKeyDown={(event) => {
          if (!inspect || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const { key } = event;
          const dx = Number(key === "ArrowRight") - Number(key === "ArrowLeft");
          const dy = Number(key === "ArrowDown") - Number(key === "ArrowUp");
          if (!dx && !dy) return;
          event.preventDefault();
          event.currentTarget.scrollBy(40 * dx, 40 * dy);
        }}
      >
        <div
          ref={frame}
          className="crop-frame"
          data-draggable={drag ? "" : undefined}
          style={inspect ? { width: printTile.width } : undefined}
        >
          {canvas ? (
            <div
              ref={holder}
              role="img"
              aria-label={`Square crop, ${printTile.width} by ${printTile.height} pixels`}
            />
          ) : (
            <div
              role="img"
              aria-label="Editing preview, not ready to print"
              aria-describedby="crop-feedback"
            >
              <EditingPreview photo={photo} review={review} />
            </div>
          )}
          {guides && <Guides review={review} />}
        </div>
      </section>
    </div>
  );
}

function Inspection({
  viewport,
  inspect,
  ready,
}: {
  viewport: RefObject<HTMLElement | null>;
  inspect: boolean;
  ready: boolean;
}) {
  const [pan, setPan] = useState<{ x: number; y: number }>();
  const output = `Preview of the ${printTile.width} × ${printTile.height} output pixels, not the physical print size.`;
  const scroll = pan ? " Scroll to see the edges without changing the crop." : "";
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const update = () => {
      const width = printTile.width - node.clientWidth;
      const height = printTile.height - node.clientHeight;
      setPan(
        width && height ? { x: node.scrollLeft / width, y: node.scrollTop / height } : undefined,
      );
    };
    if (inspect) {
      node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
      node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
    } else node.scrollTo(0, 0);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    node.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", update);
    };
  }, [inspect, viewport]);
  return (
    <div className="inspection-tools" hidden={!inspect}>
      {pan && (
        <Pan
          {...pan}
          onPan={(dx, dy) => {
            const node = viewport.current;
            if (node) node.scrollBy((node.clientWidth * dx) / 2, (node.clientHeight * dy) / 2);
          }}
        />
      )}
      <p
        id="inspection-note"
        className="file-note"
        data-reserve={ready ? undefined : output + scroll}
      >
        <span>
          {ready ? output : "Editing preview only. Not ready to print."}
          {scroll}
        </span>
      </p>
    </div>
  );
}

export function Review({
  age,
  photo,
  review,
  session,
  pending,
  onEditPoints,
  onSave,
  onSkip,
}: {
  age: Age;
  photo: Photo;
  review: ReviewState;
  session: PhotoSession;
  pending: boolean;
  onEditPoints: () => void;
  onSave: () => void;
  onSkip: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const viewport = useRef<HTMLElement>(null);
  const [inspect, setInspect] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [guides, setGuides] = useState(true);
  const { crop, pixels, checks, approval } = review;
  const issue = problem(review);
  const warnings = reviewWarnings(review);
  const warning = warnings.length > 0;

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, []);

  return (
    <>
      <div className="prompt">
        <h1 ref={heading} tabIndex={-1} aria-describedby="review-reminder">
          Review your crop
        </h1>
        <p id="review-reminder">{reviewPrompts[age]}</p>
      </div>
      <div className="workspace review-workspace" ref={watchWorkspace}>
        <CropView
          viewport={viewport}
          photo={photo}
          review={review}
          inspect={inspect}
          guides={adjust && guides}
          drag={adjust && !inspect ? session : undefined}
        />
        <div className="review-tools">
          <button
            type="button"
            disabled={!pixels && !inspect}
            data-reserve={inspect ? fullSize : fitCrop}
            aria-expanded={inspect}
            aria-describedby={inspect ? "inspection-note" : undefined}
            onClick={() => setInspect(!inspect)}
          >
            <span>{inspect ? fitCrop : fullSize}</span>
          </button>
          <button type="button" aria-expanded={adjust} onClick={() => setAdjust(!adjust)}>
            Adjust crop
          </button>
        </div>
        <Inspection viewport={viewport} inspect={inspect} ready={!!pixels} />
        {adjust && (
          <button
            type="button"
            className="secondary"
            aria-pressed={guides}
            onClick={() => setGuides(!guides)}
          >
            {guides ? "Hide guides" : "Show guides"}
          </button>
        )}
        {adjust && (
          <p className="guide-key">
            Drag in the fitted view or use the controls.{" "}
            {guides && (
              <>
                Dashed: center and {usPassportPrint.preferences.minHeadroom * 100}% top margin.
                Solid: crown, eyes and chin. Stripes show gaps.
              </>
            )}
          </p>
        )}
      </div>
      <div className="placement decision">
        {adjust && <Adjust framing={review.framing} session={session} />}
        {/* Variable-height messages must not shift the next nudge or focused slider. */}
        {issue ? (
          <p role="alert" id="crop-feedback">
            <strong>Error:</strong> {issue}
          </p>
        ) : (
          !pixels && (
            <p role="status" id="crop-feedback">
              Preparing crop…
            </p>
          )
        )}
        <div role="status" aria-atomic="true">
          {pixels && !warning && !approval && (
            <span className="visually-hidden">Crop ready for review.</span>
          )}
          {pixels && warning && (
            <div className="warnings" id="risks">
              <strong>Warning: this photo may be rejected.</strong>
              <ul>
                {warnings.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </div>
          )}
          {!!checks?.unavailable.length && (
            <p className="eye-tip" id="unavailable">
              Unavailable: {checks.unavailable.join(", ")}. Check these yourself.
            </p>
          )}
          {pixels && crop.findings.some(({ code }) => code === "eye-height") && (
            <p className="eye-tip">
              <strong>Tip:</strong> The eyes fall outside the suggested band. Check the framing;
              this isn’t a passport rule.
            </p>
          )}
          {approval && (
            <p className="selected">
              Crop selected{approval.override ? " despite warnings" : ""}. Changes will require
              another review.
            </p>
          )}
        </div>
        {pixels && (
          <button
            type="button"
            className="choose"
            aria-describedby={
              [warning && "risks", checks?.unavailable.length && "unavailable"]
                .filter(Boolean)
                .join(" ") || undefined
            }
            disabled={pending}
            onClick={() => {
              if (approval || session.approve(photo, warning ? "override" : "use")) onSave();
            }}
          >
            {approval ? "Preview print sheet" : warning ? "Use anyway" : "Use this photo"}
          </button>
        )}
        {review.error && (
          <button
            type="button"
            className="choose"
            onClick={() => {
              session.adjust({});
              heading.current?.focus();
            }}
          >
            Try again
          </button>
        )}
        <div className="review-links">
          <button type="button" className="secondary" onClick={onEditPoints}>
            Edit points
          </button>
          <button type="button" className="secondary" disabled={pending} onClick={onSkip}>
            Skip photo
          </button>
        </div>
        {adjust ? (
          <Measurements review={review} />
        ) : (
          <details>
            <summary>Measurements and checks</summary>
            <Measurements review={review} />
          </details>
        )}
      </div>
    </>
  );
}
