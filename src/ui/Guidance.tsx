import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { offlineCache } from "../offline";
import { type Age, ages, photoTips } from "../profiles/usPassportPrint";
import { About, type BuildSource, Help, PhotoTips, Privacy, repository } from "./Help";

declare const buildSource: BuildSource;

function attachNotices(container: HTMLDivElement | null) {
  if (!container) return;
  const notices = document.querySelector<HTMLTemplateElement>("template#notices");
  if (notices) container.replaceChildren(notices.content.cloneNode(true));
}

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
                  autoComplete="off"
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

export function Footer({
  welcome,
  offlineAtStartup,
}: {
  welcome: boolean;
  offlineAtStartup?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const contents = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState<"Help" | "Privacy">();
  const [checked, setChecked] = useState<boolean>();
  const offline = open === "Privacy" ? checked : offlineAtStartup;
  useLayoutEffect(() => {
    if (!open || !dialog.current || !contents.current) return;
    dialog.current.showModal();
    contents.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [open]);
  useLayoutEffect(() => {
    // A late status can wrap onto several lines above an already focused control.
    if (open !== "Privacy" || checked === undefined) return;
    const focused = document.activeElement;
    if (focused && contents.current?.contains(focused))
      focused.scrollIntoView({ block: "nearest" });
  }, [open, checked]);
  useEffect(() => {
    if (open !== "Privacy" || offlineAtStartup === undefined) return;
    let current = true;
    void offlineCache("check").then((result) => {
      if (current) setChecked(result === true);
    });
    return () => {
      current = false;
    };
  }, [open, offlineAtStartup]);
  useEffect(() => {
    const close = () => dialog.current?.close();
    window.addEventListener("pagehide", close);
    return () => window.removeEventListener("pagehide", close);
  }, []);
  return (
    <>
      <footer>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={welcome ? "Privacy: No uploads or accounts needed." : "Privacy"}
          onClick={(event) => {
            trigger.current = event.currentTarget;
            setChecked(undefined);
            setOpen("Privacy");
          }}
        >
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Zm-3.5 9.5L11 14l5-5" />
          </svg>
          {welcome ? "No uploads or accounts needed." : "Privacy"}
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => {
            trigger.current = event.currentTarget;
            setOpen("Help");
          }}
        >
          Help
        </button>
        <a
          href={repository}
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
        className="guide"
        aria-labelledby="guide-heading"
        onClose={() => {
          setOpen(undefined);
          trigger.current?.focus();
        }}
      >
        <h2 ref={heading} id="guide-heading" tabIndex={-1}>
          {open ?? "Privacy"}
        </h2>
        <button
          type="button"
          className="guide-close"
          aria-label="Close"
          title="Close"
          onClick={() => dialog.current?.close()}
        >
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M5 5l14 14M19 5 5 19" />
          </svg>
        </button>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard readers need to scroll before the first disclosure. */}
        <section ref={contents} aria-labelledby="guide-heading" tabIndex={0}>
          {open === "Help" ? (
            <>
              <Help alpha={!!buildSource.alpha} />
              <details>
                <summary>About PicProper</summary>
                <About source={buildSource}>
                  {import.meta.env.DEV ? (
                    <p>The built app’s About page includes full licenses and notices.</p>
                  ) : (
                    <div ref={attachNotices} />
                  )}
                </About>
              </details>
            </>
          ) : (
            <Privacy key={open} alpha={!!buildSource.alpha}>
              <p aria-live="polite">
                {import.meta.env.DEV
                  ? "Development server: live updates use the network. Use the built app for offline access."
                  : offline === undefined
                    ? "Checking offline access…"
                    : offline
                      ? "Ready to reopen offline in this browser. If storage is cleared, reopen online to restore the app."
                      : "Offline reopening unavailable. Keep this tab open. After saving, reopen online with site storage enabled to try again."}
              </p>
            </Privacy>
          )}
        </section>
      </dialog>
    </>
  );
}
