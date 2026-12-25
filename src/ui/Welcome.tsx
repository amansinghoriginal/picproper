import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { photoAccept } from "../core/photo";
import { ages, photoTips } from "../profiles/usPassportPrint";
import { PhotoSession } from "../session/PhotoSession";
import { Align } from "./Align";
import mark from "./mark.svg";
import { Portrait } from "./Portrait";
import { Review } from "./Review";
import { Save } from "./Save";

export function Welcome() {
  const [session] = useState(() => new PhotoSession());
  const { age, photo, error, pending } = useSyncExternalStore(session.subscribe, session.snapshot);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<"align" | "review" | "sheet">("align");
  const review = view === "align" ? undefined : photo?.review;
  const approval = view === "sheet" ? review?.approval : undefined;
  const picker = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const logo = useRef<HTMLImageElement>(null);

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
        <legend>Who’s in the photo?</legend>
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
        <span className="document">
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <rect x="4" y="2.5" width="16" height="19" rx="2" />
            <circle cx="12" cy="10" r="4" />
            <path d="M8 10h8m-4-4a7 7 0 0 1 0 8 7 7 0 0 1 0-8ZM9 17.5h6" />
          </svg>
          U.S. passport for print
        </span>
      </header>

      <main className={photo ? "editing" : undefined}>
        {approval ? (
          <Save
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
            onSave={() => setView("sheet")}
          />
        ) : photo ? (
          <Align
            key={photo.id}
            photo={photo}
            session={session}
            pending={pending}
            onReview={() => setView("review")}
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
            disabled={!ready}
            ref={picker}
            type="file"
            accept={photoAccept}
            autoComplete="off"
            aria-label="Photo file"
            onChange={({ currentTarget }) => {
              const file = currentTarget.files?.[0];
              currentTarget.value = "";
              if (file) void session.select(file);
            }}
          />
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
                : "JPEG, PNG or supported HEIC/HEIF · One photo at a time"}
          </p>
          {error && <p role="alert">{error}</p>}
          {(photo || pending) && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                if (pending) session.cancel();
                else session.reset();
                choose.current?.focus();
              }}
            >
              {pending ? "Cancel" : "Remove photo and start over"}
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
