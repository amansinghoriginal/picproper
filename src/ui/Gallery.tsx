import { useLayoutEffect, useRef } from "react";
import type { Photo, PhotoSession } from "../session/PhotoSession";
import "./gallery.css";

function progress(photo: Photo) {
  if (photo.skipped) return "Skipped · Revisit";
  if (photo.review?.approval) return "Selected";
  if (photo.review) return "Review crop";
  const count = Object.keys(photo.alignment.marks).length;
  return count ? `${count} of 4 points` : "Not started";
}

function Thumbnail({ photo }: { photo: Photo }) {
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
  onAdd: () => void;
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
  const numberOf = (id: number) => items.findIndex((item) => item.id === id) + 1;

  useLayoutEffect(() => {
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, []);

  return (
    <>
      <div className="prompt">
        <h1 tabIndex={-1} ref={heading}>
          Your photos
        </h1>
        <p role="status" aria-atomic="true">
          {count} {count === 1 ? "photo" : "photos"} · {selected.length} selected
          {skipped > 0 && ` · ${skipped} skipped`}
          {loading > 0 && ` · Opening ${loading}…`}
        </p>
      </div>
      <div className="placement">
        {next ? (
          <button className="choose" type="button" onClick={() => onOpen(next.id)}>
            Continue with photo {numberOf(next.id)}
          </button>
        ) : first ? (
          <>
            <button className="choose" type="button" onClick={() => onOpen(first.id, true)}>
              Preview photo {numberOf(first.id)}
            </button>
            <p className="file-note">
              Each sheet prints one photo twice. Open any selected photo to preview its sheet.
            </p>
          </>
        ) : (
          !loading && <p>Open a skipped photo to include it again.</p>
        )}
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
          <li key={item.id}>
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
            <button
              type="button"
              className="secondary remove"
              aria-label={`Remove photo ${index + 1}`}
              onClick={() => {
                session.remove(item.id);
                heading.current?.focus();
              }}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
