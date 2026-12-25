import { useRef } from "react";
import { type Age, ages, photoTips } from "../profiles/usPassportPrint";

export function Guidance({
  age,
  onChange,
  batch,
  review,
}: {
  age: Age;
  onChange?: (age: Age) => void;
  batch: boolean;
  review: boolean;
}) {
  const choices = (
    <>
      {onChange && (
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
                  onChange={() => onChange(option)}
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
      )}
      {batch && onChange && (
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
  if (!review) return choices;
  return (
    <details>
      <summary>Photo tips · {age}</summary>
      {choices}
      <PhotoTips />
    </details>
  );
}

export function PhotoTips() {
  return (
    <>
      <p>
        Use a sharp, unaltered color photo from the last six months. Face the camera against a plain
        white or off-white background, without shadows.
      </p>
      <p>
        Remove glasses unless medically exempt. A religious or medical head covering must leave the
        full face visible. Check documentation requirements before applying.
      </p>
      <p>
        For U.S. paper applications, not online renewal. PicProper is independent of the State
        Department and can’t guarantee acceptance.
      </p>
    </>
  );
}

export function Footer({ welcome }: { welcome: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <footer>
        <button
          type="button"
          ref={trigger}
          aria-haspopup="dialog"
          aria-label={welcome ? "Privacy: No uploads or accounts needed." : "Privacy"}
          onClick={() => {
            if (!dialog.current) return;
            dialog.current.showModal();
            dialog.current.scrollTop = 0;
            heading.current?.focus({ preventScroll: true });
          }}
        >
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Zm-3.5 9.5L11 14l5-5" />
          </svg>
          {welcome ? "No uploads or accounts needed." : "Privacy"}
        </button>
        <a
          href="https://github.com/amansinghoriginal/picproper"
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub · PicProper source (opens a new tab)"
        >
          GitHub
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M6 18 18 6M7 6h11v11" />
          </svg>
        </a>
      </footer>
      <dialog
        ref={dialog}
        aria-labelledby="privacy-heading"
        onClose={() => trigger.current?.focus()}
      >
        <h2 ref={heading} id="privacy-heading" tabIndex={-1}>
          Privacy
        </h2>
        <p>
          PicProper opens and edits photos in this tab. It doesn’t upload photos, track you or store
          your edits. Start over or close the tab to clear the session.
        </p>
        <p>
          The host can log the initial page request. Once loaded, you can finish and save offline.
          Keep this tab open. Reopening offline isn’t supported yet.
        </p>
        <p>
          Downloads stay on your device. Your browser or file provider may sync files. Avoid remote
          browsers and screen sharing for private photos.
        </p>
        <p>GitHub opens a separate site only if you follow the link.</p>
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </dialog>
    </>
  );
}
