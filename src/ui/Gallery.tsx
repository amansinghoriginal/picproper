import { useCallback, useLayoutEffect, useRef } from "react";
import type { Photo, PhotoSession } from "../session/PhotoSession";
import { keepFocusVisible } from "./focus";
import "./gallery.css";

function progress(photo: Photo) {
  if (photo.skipped) return "Skipped · Revisit";
  if (photo.review?.approval) return "Selected";
  if (photo.review) return "Review crop";
  const count = Object.keys(photo.alignment.marks).length;
  return count ? `${count} of 4 points` : "Not started";
}

export function Thumbnail({ photo }: { photo: Photo }) {
  const holder = useRef<HTMLSpanElement>(null);
  const image = (photo.review?.approval && photo.review.pixels?.canvas) ?? photo.preview;
  useLayoutEffect(() => {
    holder.current?.replaceChildren(image);
    return () => image.remove();
  }, [image]);
  return <span className="thumbnail" ref={holder} aria-hidden="true" />;
}

export function Gallery({
  session,
  limit,
  onAdd,
  onOpen,
}: {
  session: PhotoSession;
  limit: number;
  onAdd?: () => void;
  onOpen: (id: number, sheet?: boolean) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { items, notices } = session.snapshot();
  const loading = items.filter((item) => item.loading).length;
  const skipped = items.filter((item) => !item.loading && item.skipped).length;
  const selected = session.approvals();
  const next = session.next();
  const first = selected[0];
  const count = items.length;
  const previousCount = useRef(0);
  const numberOf = (id: number) => items.findIndex((item) => item.id === id) + 1;

  const watchRow = useCallback((row: HTMLLIElement | null) => {
    if (!row) return;
    return () => {
      // Capture focus before React removes a failed import's row.
      if (row.contains(document.activeElement)) heading.current?.focus();
    };
  }, []);

  useLayoutEffect(() => {
    // Adding files disables the picker trigger. Don't steal focus as each decode finishes.
    if (items.length > previousCount.current) {
      window.scrollTo(0, 0);
      heading.current?.focus();
    } else keepFocusVisible();
    previousCount.current = items.length;
  }, [items]);

  return (
    <>
      <div className="prompt">
        <h1 tabIndex={-1} ref={heading} aria-describedby="gallery-progress">
          {onAdd ? "Your photos" : "Sample photos"}
        </h1>
        <p id="gallery-progress" role="status" aria-atomic="true">
          {count} {count === 1 ? "photo" : "photos"} · {selected.length} selected
          {skipped > 0 && ` · ${skipped} skipped`}
          {loading > 0 && ` · Opening ${loading}…`}
        </p>
        {notices.length > 0 && (
          <div role="alert">
            {notices.map((message) => (
              <div key={message}>{message}</div>
            ))}
          </div>
        )}
      </div>
      <ul className="workspace gallery" aria-label="Photos">
        {items.map((item, index) => (
          <li key={item.id} ref={watchRow}>
            <button
              className="open-photo"
              type="button"
              disabled={item.loading}
              onClick={() => onOpen(item.id)}
            >
              {item.loading ? (
                <span className="thumbnail">Opening…</span>
              ) : (
                <Thumbnail photo={item} />
              )}
              <span className="visually-hidden">Open </span>Photo {index + 1}
              {!item.loading && (
                <span className={item.review?.approval ? "chosen" : "stage"}>{progress(item)}</span>
              )}
            </button>
            {onAdd && (
              <button
                type="button"
                className="secondary remove"
                aria-label={`Remove photo ${index + 1}`}
                title={`Remove photo ${index + 1}`}
                onClick={() => {
                  session.remove(item.id);
                  heading.current?.focus();
                }}
              >
                <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="placement">
        {next ? (
          <button className="choose" type="button" onClick={() => onOpen(next.id)}>
            Continue with photo {numberOf(next.id)}
          </button>
        ) : first ? (
          <button className="choose" type="button" onClick={() => onOpen(first.id, true)}>
            {selected.length === 1
              ? `Preview photo ${numberOf(first.id)}`
              : `Preview ${selected.length} selected photos`}
          </button>
        ) : (
          !loading && <p>Open a skipped photo to include it again.</p>
        )}
        {onAdd ? (
          <>
            <button
              className="secondary add"
              type="button"
              onClick={onAdd}
              disabled={count >= limit || !!loading}
              aria-describedby="allowance"
            >
              Add photos
            </button>
            <p id="allowance" className="file-note" aria-live="polite">
              {count > limit
                ? `All ${count} photos kept. To add more at this width, reduce the batch to fewer than ${limit}.`
                : count === limit
                  ? `Limit of ${limit} reached. Remove a photo to add another.`
                  : `Up to ${limit} photos at this screen width.`}
            </p>
          </>
        ) : (
          <p className="file-note">
            Practice with these drawings. Exit the demo to choose your own photos.
          </p>
        )}
      </div>
    </>
  );
}
