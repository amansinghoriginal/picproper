import { useLayoutEffect, useRef, useState } from "react";
import { type Age, printTile, reviewPrompts, usPassportPrint } from "../profiles/usPassportPrint";
import type { Photo, PhotoSession } from "../session/PhotoSession";
import { type Review as ReviewState, reviewWarnings } from "../session/Review";
import { Adjust, Guides, Measurements } from "./Framing";
import "./review.css";

function problem({ crop, error }: ReviewState) {
  if (error) return error;
  if (crop.ok) return;
  if (crop.findings.some(({ code }) => code === "coverage")) {
    return "The photo doesn’t fill the square. Zoom in or reset framing.";
  }
  if (crop.findings.some(({ code }) => code === "off-crop")) {
    return "A marked point is outside the square. Move the photo or zoom out.";
  }
  return "Check all four points or reset framing.";
}

function CropView({
  review,
  guides,
  inspect,
}: {
  review: ReviewState;
  guides: boolean;
  inspect: boolean;
}) {
  const viewport = useRef<HTMLElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const canvas = review.pixels?.canvas;
  useLayoutEffect(() => {
    if (!canvas) return;
    holder.current?.replaceChildren(canvas);
    return () => canvas.remove();
  }, [canvas]);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || !inspect || !canvas) return;
    node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
    node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
  }, [inspect, canvas]);
  const issue = problem(review);
  return (
    <div className="mat">
      <section
        ref={viewport}
        className={`crop-viewport${inspect && canvas ? " exact" : ""}`}
        aria-label={inspect ? "100% inspection, scroll to see the edges" : "Crop preview"}
        tabIndex={inspect && canvas ? 0 : undefined}
      >
        {canvas ? (
          <div className="crop-frame" style={inspect ? { width: printTile.width } : undefined}>
            <div
              ref={holder}
              role="img"
              aria-label={`Square crop, ${printTile.width} by ${printTile.height} pixels`}
            />
            {guides && review.crop.ok && <Guides crop={review.crop} />}
          </div>
        ) : (
          <div className="crop-placeholder">
            {issue ? (
              <p role="alert">
                <strong>Error:</strong> {issue}
              </p>
            ) : (
              <p role="status">Preparing crop…</p>
            )}
          </div>
        )}
      </section>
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
  const [inspect, setInspect] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [guides, setGuides] = useState(true);
  const { crop, pixels, checks, approval } = review;
  const warnings = reviewWarnings(review);
  const warning = warnings.length > 0;

  useLayoutEffect(() => {
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, []);

  return (
    <>
      <div className="prompt">
        <h1 ref={heading} tabIndex={-1}>
          Review your crop
        </h1>
        <p>{reviewPrompts[age]}</p>
      </div>
      <div className="workspace review-workspace">
        <CropView review={review} inspect={inspect} guides={adjust && guides} />
        <div className="review-tools">
          <button
            type="button"
            disabled={!pixels && !inspect}
            aria-pressed={inspect}
            onClick={() => setInspect(!inspect)}
          >
            {inspect ? "Fit crop" : "Inspect at 100%"}
          </button>
          <button type="button" aria-expanded={adjust} onClick={() => setAdjust(!adjust)}>
            Adjust framing
          </button>
        </div>
        {inspect && (
          <p className="file-note">100% · Scroll to see the edges. This won’t change your crop.</p>
        )}
        {adjust && (
          <>
            <button
              type="button"
              className="secondary"
              aria-pressed={guides}
              onClick={() => setGuides(!guides)}
            >
              {guides ? "Hide guides" : "Show guides"}
            </button>
            {guides && (
              <p className="guide-key">
                Dashed: center and {usPassportPrint.preferences.minHeadroom * 100}% top margin.
                Solid: crown, eyes and chin.
              </p>
            )}
          </>
        )}
      </div>
      <div className="placement decision">
        {adjust && <Adjust framing={review.framing} session={session} />}
        <div role="status" aria-atomic="true">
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
          <button type="button" className="choose" onClick={() => session.adjust({})}>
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
