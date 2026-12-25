import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ages, photoTips } from "../profiles/usPassportPrint";
import { PhotoSession } from "../session/PhotoSession";
import mark from "./mark.svg";
import { Portrait } from "./Portrait";

export function Welcome() {
  const [session] = useState(() => new PhotoSession());
  const { age, photo, error, pending } = useSyncExternalStore(session.subscribe, session.snapshot);
  const [ready, setReady] = useState(false);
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

      <main>
        {photo ? (
          <>
            <div className="intro">
              <h1>Your photo</h1>
              <p>Check that the whole head is in view and the face is in focus.</p>
            </div>
            <div
              className="preview"
              role="img"
              aria-label="Selected photo"
              ref={(node) => {
                if (node) node.replaceChildren(photo.preview);
              }}
            />
          </>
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
          <input
            hidden
            disabled={!ready}
            ref={picker}
            type="file"
            accept="image/jpeg,image/png"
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
            className="choose"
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
                  : "Photo ready"
                : "JPEG or PNG · One photo at a time"}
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
