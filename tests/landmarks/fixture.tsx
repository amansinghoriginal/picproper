import { useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { prepareCompressor } from "../../src/core/compress";
import { offlineCache } from "../../src/offline";
import { assessQuality } from "../../src/profiles/usPassportQuality";
import { restrict } from "../../src/startup";
import { Align } from "../../src/ui/Align";
import { Gallery } from "../../src/ui/Gallery";
import { Review } from "../../src/ui/Review";
import { Save } from "../../src/ui/Save";
import { AssistedSession } from "../../src/vision/AssistedSession";
import { type Inventory, LandmarkWorker } from "../../src/vision/client";
import "../../src/ui/welcome.css";

declare const drawings: { name: string; png: string }[];
declare const inventory: Inventory;
declare const modelId: string;

function drawing(index: number) {
  const sample = drawings[index];
  if (!sample) throw new Error("Unknown drawing");
  return new Blob([Uint8Array.from(atob(sample.png), (c) => c.charCodeAt(0))], {
    type: "image/png",
  });
}

const root = createRoot(document.getElementById("root") as HTMLElement);
const worker = new LandmarkWorker();
const session = new AssistedSession(worker, render, checkDrawing);
let ready = false;
let left = false;

// Only this drawing fixture rehearses warnings. Blur missed a held-out
// target, so even here it stays a human check.
async function checkDrawing(tile: ImageData) {
  const warnings: string[] = [];
  const unavailable: string[] = [];
  const quality = assessQuality(tile);
  for (const [key, label] of [
    ["clipping", "exposure"],
    ["shadow", "shadows"],
    ["color", "background color"],
    ["pattern", "background pattern"],
  ] as const) {
    const check = quality[key];
    if (check.status === "advisory") warnings.push(check.remedy);
    else if (check.status !== "clear") unavailable.push(label);
  }
  const faces = await worker.checkFaces(tile);
  if (faces === "multiple")
    warnings.push("Another face may be visible. Reframe or retake with only one person in view.");
  else if (faces !== "single") unavailable.push("other faces");
  return { warnings, unavailable };
}

function Fixture() {
  const { age, items, photo, pending } = useSyncExternalStore(session.subscribe, session.snapshot);
  const [index, select] = useState(1);
  const [view, setView] = useState<"align" | "review" | "save">("align");
  const review = view !== "align" && photo?.review;
  const status = session.status;
  function open(id?: number) {
    session.open(id);
    setView("review");
  }
  function manual() {
    if (status !== "checking") return;
    worker.stop();
    session.manual();
  }
  return (
    <>
      <header>
        Synthetic drawings only
        <p role="status">
          {!ready
            ? "Preparing…"
            : {
                available: "Suggestions available",
                checking: "Looking for one face. You can start manually.",
                suggested: "Check the suggested eyes and chin. Mark the crown yourself.",
                manual: "Mark all points manually.",
              }[status]}
        </p>
        {items.length <= 1 && (
          <>
            <select
              aria-label="Drawing"
              value={index}
              onChange={(e) => select(Number(e.target.value))}
            >
              {drawings.map(({ name }, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!ready || pending}
              onClick={() => {
                manual();
                setView("align");
                void session.select(drawing(index));
              }}
            >
              Open drawing
            </button>
          </>
        )}
        {!items.length && (
          <button
            type="button"
            disabled={!ready || pending}
            onClick={() => {
              void session.add([drawing(1), drawing(2)], 6);
            }}
          >
            Open batch
          </button>
        )}
        {photo && items.length > 1 && (
          <button type="button" onClick={() => open()}>
            Gallery
          </button>
        )}
        {!!items.length && (
          <button
            type="button"
            onClick={() => {
              // The fixture compares against a second alignment with inference disabled.
              worker.stop();
              session.reset();
            }}
          >
            Start over
          </button>
        )}
      </header>
      <main
        className="editing"
        onPointerDownCapture={manual}
        onKeyDownCapture={manual}
        onClickCapture={manual}
      >
        {photo && review && view === "save" && review.approval ? (
          <Save session={session} approval={review.approval} onReview={open} />
        ) : photo && review ? (
          <Review
            age={age}
            photo={photo}
            session={session}
            review={review}
            pending={pending}
            onEditPoints={() => setView("align")}
            onSkip={() => session.skip()}
            onSave={() => setView("save")}
          />
        ) : photo ? (
          <Align
            key={`${photo.id}-${status === "suggested"}`}
            photo={photo}
            session={session}
            pending={pending}
            onReview={() => setView("review")}
            onSkip={items.length > 1 ? () => session.skip() : undefined}
          />
        ) : items.length ? (
          <Gallery session={session} limit={6} onOpen={open} />
        ) : (
          <h1>Landmark test</h1>
        )}
      </main>
    </>
  );
}

function render() {
  root.render(<Fixture />);
}

async function start() {
  const cache = await offlineCache("prepare", modelId);
  restrict(
    "default-src 'none'; script-src 'wasm-unsafe-eval'; worker-src blob:; manifest-src 'self'",
  );
  if (!left && typeof cache === "string") await worker.start(cache, inventory);
  restrict("script-src 'none'; worker-src blob:");
  if (!left) await prepareCompressor();
  restrict("worker-src 'none'");
  ready = true;
  render();
}

window.addEventListener("pagehide", () => {
  left = true;
  flushSync(() => session.reset());
});
render();
if (document.readyState === "complete") void start();
else window.addEventListener("load", start, { once: true });
