import { prepareCompressor } from "./core/compress";
import { offlineReady } from "./offline";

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
  const canReopen = await offlineReady("prepare");
  // A Blob worker inherits the policies in force at creation, not later changes.
  // Block even same-origin script imports before its first instruction.
  restrict(
    "default-src 'none'; worker-src blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'",
  );
  await prepareCompressor();
  restrict("worker-src 'none'");
  return canReopen;
}
