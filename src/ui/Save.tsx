import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PhotoSession } from "../session/PhotoSession";
import { maxCopies, type PrintQueue, printQueue } from "../session/PrintQueue";
import type { Approval } from "../session/Review";
import { keepFocusVisible, watchWorkspace } from "./focus";
import { Thumbnail } from "./Gallery";
import { PrintingTips } from "./Help";
import { usePrintFile } from "./usePrintFile";
import "./save.css";

const quantities = Array.from({ length: maxCopies }, (_, i) => i + 1);

function status(file: ReturnType<typeof usePrintFile>, kind?: string) {
  if (file.error) return;
  if (file.busy) return "Checking all photos…";
  if (file.requested) {
    const { id, count, photo } = file.requested;
    const what = count === 1 ? "Download" : `${count} downloads`;
    // Replace only the message, even when the same photo is requested again.
    return (
      <span key={id}>
        {what} requested{photo ? ` for photo ${photo}` : ""}. Check your downloads.
      </span>
    );
  }
  if (!file.ready) return "Checking the print file…";
  const action = kind ? `Save this ${kind}` : "Ready to save";
  return `${action} · ${file.size.width} × ${file.size.height} pixels`;
}

function Copies({
  queue,
  onChange,
}: {
  queue: PrintQueue;
  onChange: (approval: Approval, copies: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Print copies</summary>
      <p>Copies stay together. An odd total gets one spare on the last sheet.</p>
      {open &&
        queue.photos.map(({ approval, number, copies, photo }) => (
          <div className="print-option" key={approval.id}>
            <Thumbnail photo={photo} />
            <label htmlFor={`copies-${number}`}>
              <span className="visually-hidden">Copies of </span>Photo {number}
            </label>
            <select
              id={`copies-${number}`}
              value={copies}
              onChange={(event) => onChange(approval, Number(event.currentTarget.value))}
            >
              {quantities.map((quantity) => (
                <option key={quantity}>{quantity}</option>
              ))}
            </select>
          </div>
        ))}
    </details>
  );
}

export function Save({
  session,
  approval,
  onReview,
}: {
  session: PhotoSession;
  approval: Approval;
  onReview: (id: number) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const snapshot = session.snapshot();
  const queue = useMemo(() => printQueue(session, snapshot), [session, snapshot]);
  const [individual, setIndividual] = useState(false);
  const [page, setPage] = useState(() => {
    const first = queue.photos.find((entry) => entry.approval === approval);
    return Math.floor((first?.start ?? 0) / 2);
  });
  const count = individual ? queue.photos.length : queue.sheets;
  const index = Math.min(page, count - 1);
  const sheet = individual ? undefined : queue.sheet(index);
  const photo = sheet?.left ?? queue.photos[index];
  const file = usePrintFile(queue, individual, index, snapshot.format);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (file.error || file.busy || file.requested) keepFocusVisible();
  }, [file.error, file.busy, file.requested]);

  if (!photo) return null;
  const kind = individual ? "photo" : "sheet";
  const summary = sheet
    ? sheet.left === sheet.right
      ? `Photo ${photo.number} twice${sheet.spare ? " · 1 spare" : ""}`
      : `Photo ${photo.number} + Photo ${sheet.right.number}`
    : `Photo ${photo.number}`;

  function move(step: number) {
    if (index + step >= 0 && index + step < count) setPage(index + step);
  }

  return (
    <>
      <div className="prompt">
        <h1 ref={heading} tabIndex={-1} aria-describedby="preview-summary">
          {queue.photos.length > 1
            ? "Save your photos"
            : individual
              ? "Save your photo"
              : "Save your sheet"}
        </h1>
        <p>
          {individual
            ? "One 2 × 2 inch file per photo, without guides."
            : "Two 2 × 2 inch photos per 4 × 6 print."}
        </p>
      </div>
      <div className="workspace prints" ref={watchWorkspace}>
        <div
          className={`sheet-mat${individual ? " single" : ""}`}
          onPointerDown={(event) => {
            swipe.current =
              event.isPrimary && event.button === 0
                ? { id: event.pointerId, x: event.clientX, y: event.clientY }
                : null;
          }}
          onPointerCancel={() => {
            swipe.current = null;
          }}
          onPointerUp={(event) => {
            const start = swipe.current;
            swipe.current = null;
            if (!start || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(event.clientY - start.y))
              move(dx < 0 ? 1 : -1);
          }}
        >
          <canvas
            ref={file.preview}
            role="img"
            aria-label={
              individual
                ? `${summary}, square crop without guides`
                : `Print sheet: ${summary}, cutting guides and a one-inch (25.4 mm) scale line`
            }
            hidden={!file.ready}
          />
          {!file.ready && <p>{file.error ? "Preview unavailable" : "Preparing preview…"}</p>}
        </div>
        <div className="pagination">
          {count > 1 && (
            <button
              type="button"
              aria-label={`Previous ${kind}`}
              aria-disabled={!index}
              onClick={() => move(-1)}
            >
              <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                <path d="m15 5-7 7 7 7" />
              </svg>
            </button>
          )}
          <p id="preview-summary" aria-live="polite" aria-atomic="true">
            {count > 1 && (
              <strong>
                {individual ? "File" : "Sheet"} {index + 1} of {count}
              </strong>
            )}
            {summary}
          </p>
          {count > 1 && (
            <button
              type="button"
              aria-label={`Next ${kind}`}
              aria-disabled={index + 1 === count}
              onClick={() => move(1)}
            >
              <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                <path d="m9 5 7 7-7 7" />
              </svg>
            </button>
          )}
        </div>
      </div>
      <div className="placement decision">
        <fieldset>
          <legend className="visually-hidden">Save as</legend>
          <div className="choices output">
            {["Print sheets", "Individual"].map((label, i) => (
              <label key={label}>
                <input
                  type="radio"
                  name="output"
                  checked={individual === (i === 1)}
                  onChange={() => {
                    setIndividual(i === 1);
                    setPage(individual ? Math.floor(photo.start / 2) : queue.photos.indexOf(photo));
                  }}
                />
                <span>
                  <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                    <path d="m5 12 5 5L20 7" />
                  </svg>
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {file.error && (
          <p id="save-error" role="alert">
            {file.error}
          </p>
        )}
        {file.retry ? (
          <button
            type="button"
            className="choose"
            onClick={() => {
              file.retry?.();
              heading.current?.focus();
            }}
          >
            Try again
          </button>
        ) : (
          <button
            type="button"
            className="choose"
            disabled={!file.ready || file.busy}
            aria-describedby="preview-summary"
            onClick={file.save}
          >
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
            </svg>
            Save {snapshot.format}
          </button>
        )}
        {individual && count > 1 && (
          <button
            type="button"
            className="secondary"
            onClick={file.saveAll}
            disabled={!file.ready}
            aria-disabled={file.busy || undefined}
            aria-describedby={file.error ? "save-error" : undefined}
          >
            Save all {count} photos
          </button>
        )}
        <p className="file-note" role="status" aria-atomic="true">
          {status(file, count > 1 ? kind : undefined)}
        </p>
        <label className="print-option">
          File format
          <select
            value={snapshot.format}
            onChange={(event) =>
              session.setFormat(event.currentTarget.value === "JPEG" ? "JPEG" : "PNG")
            }
          >
            <option>PNG</option>
            <option>JPEG</option>
          </select>
        </label>
        {file.separate.length > 0 && (
          <details>
            <summary>Missing files? Save separately</summary>
            {file.separate.map((save, i) => (
              <button
                type="button"
                className="secondary"
                onClick={save}
                key={queue.photos[i]?.number}
              >
                Save photo {queue.photos[i]?.number}
              </button>
            ))}
          </details>
        )}
        {!individual && (
          <Copies
            queue={queue}
            onChange={(selection, copies) => {
              session.setCopies(selection, copies);
              setPage(0);
            }}
          />
        )}
        <div className="review-links">
          <button type="button" className="secondary" onClick={() => onReview(photo.approval.id)}>
            {snapshot.items.length === 1 ? "Back to review" : `Review photo ${photo.number}`}
          </button>
          {sheet && sheet.right !== photo && (
            <button
              type="button"
              className="secondary"
              onClick={() => onReview(sheet.right.approval.id)}
            >
              Review photo {sheet.right.number}
            </button>
          )}
        </div>
        {!individual && (
          <details>
            <summary>Printing tips</summary>
            <PrintingTips />
          </details>
        )}
      </div>
    </>
  );
}
