import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ages, photoTips } from "../profiles/usPassportPrint";
import { PhotoSession } from "../session/PhotoSession";
import { Align } from "./Align";
import { Gallery } from "./Gallery";
import mark from "./mark.svg";
import { Portrait } from "./Portrait";
import { Review } from "./Review";
import { Save } from "./Save";

const wide = window.matchMedia("(min-width: 920px)");
function watchWidth(listener: () => void) {
  wide.addEventListener("change", listener);
  return () => wide.removeEventListener("change", listener);
}
const batchLimit = () => (wide.matches ? 12 : 6);

export function Welcome() {
  const [session] = useState(() => new PhotoSession());
  const { age, items, photo, error, notices, pending } = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
  );
  const limit = useSyncExternalStore(watchWidth, batchLimit);
  const gallery = items.length > 0 && !photo;
  const batch = items.length > 1;
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<"align" | "review" | "sheet">("align");
  const review = view === "align" ? undefined : photo?.review;
  const approval = view === "sheet" ? review?.approval : undefined;
  const picker = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const logo = useRef<HTMLImageElement>(null);
  const previousCount = useRef(0);

  useEffect(() => {
    if (previousCount.current && !items.length) choose.current?.focus();
    previousCount.current = items.length;
  }, [items.length]);

  function open(id?: number, sheet = false) {
    session.open(id);
    setView(sheet ? "sheet" : "review");
  }

  function skip() {
    session.skip();
    setView("review");
  }

  useEffect(() => {
    async function finishStartup() {
      await logo.current?.decode().catch(() => {});
      if (import.meta.env.PROD) {
        // A second policy can only tighten the build's same-origin startup policy.
        const policy = document.createElement("meta");
        policy.httpEquiv = "Content-Security-Policy";
        policy.content = "default-src 'none'; base-uri 'none'; form-action 'none'";
        document.head.append(policy);
      }
      setReady(true);
    }
    const reset = () => session.reset();
    if (document.readyState === "complete") void finishStartup();
    else window.addEventListener("load", finishStartup);
    window.addEventListener("pagehide", reset);
    return () => {
      window.removeEventListener("load", finishStartup);
      window.removeEventListener("pagehide", reset);
      reset();
    };
  }, [session]);

  const guidance = (
    <>
      <fieldset>
        <legend>{batch ? "Guidance for all photos" : "Who’s in the photo?"}</legend>
        <div className="choices">
          {ages.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="age"
                value={option}
                checked={age === option}
                onChange={() => session.edit(option)}
              />
              <span>
                <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                  <path d="m5 12 5 5L20 7" />
                </svg>
                {option}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {batch && (
        <p className="batch-note">Changing guidance clears all print selections, not your edits.</p>
      )}
      <p className="tip" role="status" aria-atomic="true">
        <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
          <path d="M9 17c0-3-4-4-4-9a7 7 0 1 1 14 0c0 5-4 6-4 9Zm1 4h4" />
        </svg>
        {photoTips[age]}
      </p>
    </>
  );

  return (
    <>
      <header>
        <div className="brand">
          <img ref={logo} src={mark} alt="" width="40" height="40" />
          PicProper
        </div>
        {batch && photo ? (
          <button type="button" className="secondary all-photos" onClick={() => open()}>
            All photos{" "}
            <span aria-live="polite">
              · {items.indexOf(photo) + 1} of {items.length}
            </span>
          </button>
        ) : (
          <span className="document">
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
              <rect x="4" y="2.5" width="16" height="19" rx="2" />
              <circle cx="12" cy="10" r="4" />
              <path d="M8 10h8m-4-4a7 7 0 0 1 0 8 7 7 0 0 1 0-8ZM9 17.5h6" />
            </svg>
            U.S. passport for print
          </span>
        )}
      </header>

      <main className={gallery ? "editing photos" : photo ? "editing" : undefined}>
        {gallery ? (
          <Gallery
            session={session}
            limit={limit}
            onAdd={() => picker.current?.click()}
            onOpen={open}
          />
        ) : approval ? (
          <Save
            key={approval.id}
            approval={approval}
            session={session}
            pending={pending}
            onReview={() => setView("review")}
          />
        ) : photo && review ? (
          <Review
            key={photo.id}
            photo={photo}
            review={review}
            session={session}
            pending={pending}
            onEditPoints={() => setView("align")}
            onSkip={skip}
            onSave={() => {
              if (batch && !review.approval) open(session.next()?.id);
              else setView("sheet");
            }}
          />
        ) : photo ? (
          <Align
            key={photo.id}
            photo={photo}
            session={session}
            pending={pending}
            onReview={() => setView("review")}
            onSkip={batch ? skip : undefined}
          />
        ) : (
          <>
            <div className="intro">
              <h1>
                Passport photos, <span>made simple.</span>
              </h1>
              <p>
                Use a photo from the last six months with a plain white or off-white background.
              </p>
            </div>
            <Portrait age={age} />
          </>
        )}

        <div className="guidance">
          {approval ? null : review ? (
            <details>
              <summary>Photo tips · {age}</summary>
              {guidance}
              <p>
                Use a sharp, unaltered color photo from the last six months. Check for a plain white
                or off-white background without shadows. Keep the full face visible, including under
                any head covering.
              </p>
            </details>
          ) : (
            guidance
          )}
          <input
            hidden
            disabled={!ready || (batch && !gallery)}
            ref={picker}
            type="file"
            multiple={!photo}
            accept="image/jpeg,image/png"
            autoComplete="off"
            aria-label="Photo file"
            onChange={({ currentTarget }) => {
              const files = Array.from(currentTarget.files ?? []);
              currentTarget.value = "";
              if (gallery || files.length > 1) void session.add(files, batchLimit());
              else if (files[0]) void session.select(files[0]);
            }}
          />
          {photo && !batch && !pending && (
            <button type="button" className="secondary" onClick={() => open()}>
              Add or manage photos
            </button>
          )}
          {!gallery && !batch && (
            <>
              <button
                type="button"
                className={photo ? "secondary replace" : "choose"}
                disabled={!ready}
                ref={choose}
                onClick={() => picker.current?.click()}
              >
                <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                  <rect x="3" y="3" width="18" height="18" rx="3" />
                  <circle cx="9" cy="9" r="2" />
                  <path d="m3 18 5-5 3 3 5-6 5 6" />
                </svg>
                {photo ? "Choose another photo" : "Choose a photo"}
              </button>
              <p className="file-note" aria-live="polite">
                {pending
                  ? "Opening photo…"
                  : photo
                    ? error
                      ? "Your previous photo is still open."
                      : review
                        ? null
                        : "Photo ready"
                    : `Choose up to ${limit} photos for the same age group.`}
              </p>
              {error && <p role="alert">{error}</p>}
            </>
          )}
          {!gallery && notices.length > 0 && <p role="alert">{notices.join(" ")}</p>}
          {(items.length > 0 || pending) && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                if (pending) session.cancel();
                else session.reset();
                choose.current?.focus();
              }}
            >
              {pending
                ? "Cancel"
                : batch
                  ? "Start over · Remove all photos"
                  : "Remove photo and start over"}
            </button>
          )}
        </div>
      </main>

      <footer>
        <span>
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Zm-3.5 9.5L11 14l5-5" />
          </svg>
          No uploads or accounts needed.
        </span>
        <a href="https://github.com/amansinghoriginal/picproper" rel="noreferrer">
          GitHub
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M6 18 18 6M7 6h11v11" />
          </svg>
        </a>
      </footer>
    </>
  );
}
