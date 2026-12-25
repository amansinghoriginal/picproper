import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { photoAccept } from "../core/photo";
import { PhotoSession } from "../session/PhotoSession";
import { enterPrivateMode, landmarks } from "../startup";
import { AssistedSession } from "../vision/AssistedSession";
import { Align } from "./Align";
import { Gallery } from "./Gallery";
import { Footer, Guidance } from "./Guidance";
import { FileTips, PhotoTips } from "./Help";
import mark from "./mark.svg";
import { Portrait, samples } from "./Portrait";
import { Review } from "./Review";
import { Save } from "./Save";

const wide = window.matchMedia("(min-width: 920px)");
function watchWidth(listener: () => void) {
  wide.addEventListener("change", listener);
  return () => wide.removeEventListener("change", listener);
}
const batchLimit = () => (wide.matches ? 12 : 6);

export function Welcome() {
  const [demo, setDemo] = useState<"loading" | "ready">();
  const [manual] = useState(() => new PhotoSession());
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [assisted] = useState(() => landmarks && new AssistedSession(landmarks, refresh));
  const session = !demo && assisted ? assisted : manual;
  const { age, items, photo, error, notices, pending } = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
  );
  const limit = useSyncExternalStore(watchWidth, batchLimit);
  const [sampleError, setSampleError] = useState(false);
  const [seenNotices, setSeenNotices] = useState<readonly string[]>();
  const sampleRun = useRef<symbol | null>(null);
  const gallery = items.length > 0 && !photo;
  const batch = items.length > 1;
  const welcome = !demo && !items.length;
  const [offlineAtStartup, setOfflineAtStartup] = useState<boolean>();
  const ready = offlineAtStartup !== undefined;
  const [view, setView] = useState<"align" | "review" | "sheet">("align");
  const review = view === "align" ? undefined : photo?.review;
  const approval = view === "sheet" ? review?.approval : undefined;
  const picker = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const logo = useRef<HTMLImageElement>(null);
  const wasWelcome = useRef(true);

  useLayoutEffect(() => {
    if (!wasWelcome.current && welcome) {
      window.scrollTo(0, 0);
      choose.current?.focus();
      choose.current?.scrollIntoView({ block: "nearest" });
    }
    wasWelcome.current = welcome;
  }, [welcome]);

  const reset = useCallback(() => {
    sampleRun.current = null;
    setDemo(undefined);
    setSampleError(false);
    setSeenNotices(undefined);
    setView("align");
    assisted?.reset();
    manual.reset();
  }, [assisted, manual]);

  async function trySamples() {
    if (!ready || !welcome || session.snapshot().pending || sampleRun.current) return;
    reset();
    manual.edit(age);
    const run = Symbol();
    sampleRun.current = run;
    setDemo("loading");
    try {
      await manual.add(samples(age), 6);
      if (sampleRun.current !== run) return;
      if (manual.snapshot().notices.length) throw new Error("Incomplete demo");
      setDemo("ready");
    } catch {
      if (sampleRun.current !== run) return;
      reset();
      setSampleError(true);
    }
  }

  function open(id?: number, sheet = false) {
    if (gallery) setSeenNotices(notices);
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
      setOfflineAtStartup(import.meta.env.PROD ? await enterPrivateMode() : false);
    }
    if (document.readyState === "complete") void finishStartup();
    else window.addEventListener("load", finishStartup);
    // A history entry can freeze immediately. Release canvases and URLs before that.
    const leave = () => flushSync(reset);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("load", finishStartup);
      window.removeEventListener("pagehide", leave);
      reset();
    };
  }, [reset]);

  return (
    <>
      <header>
        <div className="brand">
          <img ref={logo} src={mark} alt="" width="40" height="40" />
          PicProper
          {landmarks && <span className="alpha">Alpha</span>}
        </div>
        {photo ? (
          <button
            type="button"
            className="secondary all-photos"
            disabled={pending}
            onClick={() => open()}
          >
            {batch ? "All photos" : "Add or manage photos"}
            {batch && !approval && (
              <span>
                {" "}
                · {items.indexOf(photo) + 1} of {items.length}
              </span>
            )}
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
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {photo &&
          batch &&
          !approval &&
          `Photo ${items.indexOf(photo) + 1} of ${items.length}. ${session.approvals().length} selected. ${items.filter((item) => !item.loading && item.skipped).length} skipped.`}
      </div>
      {demo && (
        <div className="demo">
          <strong>Demo · {age} drawings</strong>
          <button type="button" onClick={reset}>
            Exit demo
          </button>
        </div>
      )}
      <main className={welcome ? undefined : gallery ? "editing photos" : "editing"}>
        {demo === "loading" ? (
          <div className="prompt">
            <h1>Preparing samples…</h1>
          </div>
        ) : gallery ? (
          <Gallery
            session={session}
            limit={limit}
            onAdd={demo ? undefined : () => picker.current?.click()}
            onOpen={open}
          />
        ) : approval && pending ? (
          <div className="prompt">
            <h1>Opening photo…</h1>
          </div>
        ) : approval ? (
          <Save key={approval.id} approval={approval} session={session} onReview={open} />
        ) : photo && review ? (
          <Review
            key={photo.id}
            age={age}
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
            assistant={demo ? undefined : assisted}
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
              <p>Make two passport photos for the price of one 4 × 6 print.</p>
            </div>
            <Portrait age={age} />
          </>
        )}
        {demo !== "loading" && !(demo && approval) && (
          <div
            className="guidance"
            key={photo ? `tips-${photo.id}` : gallery ? "gallery" : "welcome"}
          >
            {!approval && (
              <Guidance
                age={age}
                onChange={demo ? undefined : (option) => session.edit(option)}
                batch={batch}
                review={!!review}
              />
            )}
            {!demo && (
              <>
                <input
                  hidden
                  disabled={!ready || (batch && !gallery)}
                  ref={picker}
                  type="file"
                  multiple={!photo}
                  accept={photoAccept}
                  autoComplete="off"
                  aria-label="Photo file"
                  onChange={({ currentTarget }) => {
                    const files = Array.from(currentTarget.files ?? []);
                    currentTarget.value = "";
                    if (!ready || currentTarget.disabled || sampleRun.current || !files.length)
                      return;
                    setSampleError(false);
                    if (gallery || files.length > 1) void session.add(files, batchLimit());
                    else if (files[0]) void session.select(files[0]);
                  }}
                />
                {!gallery && !batch && (
                  <>
                    <button
                      type="button"
                      className={photo ? "secondary replace" : "choose"}
                      disabled={!ready}
                      ref={choose}
                      aria-describedby={error ? "file-error" : undefined}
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
                            : review || landmarks
                              ? null
                              : "Photo ready"
                          : landmarks && !ready
                            ? "Preparing on-device suggestions…"
                            : `Choose up to ${limit} photos for the same age group.`}
                    </p>
                    {error && (
                      <p id="file-error" role="alert">
                        {error}
                      </p>
                    )}
                  </>
                )}
                {!gallery && notices.length > 0 && notices !== seenNotices && (
                  <p role="alert">{notices.join(" ")}</p>
                )}
                {welcome && (
                  <>
                    {sampleError && (
                      <p role="alert">Couldn’t open the samples. Try again or choose a photo.</p>
                    )}
                    <div className="extras">
                      <button
                        type="button"
                        className="secondary"
                        disabled={!ready || pending}
                        onClick={trySamples}
                      >
                        Try 3 samples
                      </button>
                      <details>
                        <summary>Photo tips</summary>
                        <PhotoTips />
                        <FileTips />
                      </details>
                    </div>
                  </>
                )}
                {(items.length > 0 || pending) && (
                  <button
                    type="button"
                    className="secondary clear"
                    onClick={() => {
                      if (pending) {
                        session.cancel();
                        choose.current?.focus();
                      } else reset();
                    }}
                  >
                    {pending
                      ? "Cancel"
                      : batch
                        ? "Start over · Remove all photos"
                        : "Remove photo and start over"}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </main>
      <Footer welcome={welcome} offlineAtStartup={offlineAtStartup} />
    </>
  );
}
