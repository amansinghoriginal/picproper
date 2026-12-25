import { prepareCompressor } from "./core/compress";
import { offlineCache } from "./offline";
import { type Inventory, LandmarkWorker } from "./vision/client";

declare const editorInventory: Inventory | null;
export const landmarks = editorInventory ? new LandmarkWorker() : undefined;

export function restrict(content: string) {
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = content;
  document.head.append(policy);
}

// The final origin and mount aren't known until the built script starts.
if (import.meta.env.PROD) {
  const worker = new URL("sw.js", location.href);
  const manifest = new URL("manifest.webmanifest", location.href);
  restrict(`worker-src ${worker} blob:; manifest-src ${manifest}`);
}

export async function enterPrivateMode() {
  let left = false;
  window.addEventListener(
    "pagehide",
    () => {
      left = true;
    },
    { once: true },
  );
  const cache = await offlineCache("prepare");
  // A Blob worker inherits the policies in force at creation, not later changes.
  // Block even same-origin script imports before its first instruction.
  restrict(
    `default-src 'none'; ${landmarks ? "script-src 'wasm-unsafe-eval'; " : ""}worker-src blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'`,
  );
  if (landmarks && editorInventory) {
    if (!left && typeof cache === "string") await landmarks.start(cache, editorInventory);
    restrict("script-src 'none'; worker-src blob:");
  }
  if (!left) await prepareCompressor();
  restrict("worker-src 'none'");
  return landmarks ? typeof cache === "string" : cache === true;
}
