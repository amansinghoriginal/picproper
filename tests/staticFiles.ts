import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const built = readdirSync("dist/assets");
function asset(pattern: RegExp) {
  const matches = built.filter((file) => pattern.test(file));
  if (matches.length !== 1) throw new Error(`Expected one production asset for ${pattern}`);
  return `assets/${matches[0]}`;
}

// Check the independent build output, not the worker's description of its own cache.
export const script = asset(/^index-[\w-]+\.js$/);
export const style = asset(/^index-[\w-]+\.css$/);
export const mark = asset(/^mark-[\w-]+\.svg$/);
export const staticFiles = new Map([
  ["index.html", "text/html; charset=utf-8"],
  [script, "text/javascript"],
  [style, "text/css"],
  [mark, "image/svg+xml"],
  ["manifest.webmanifest", "application/manifest+json"],
  ["picproper-192.png", "image/png"],
  ["picproper-512.png", "image/png"],
]);

export const expectedCache = [...staticFiles].map(([path, type]) => ({
  path,
  type,
  hash: createHash("sha256")
    .update(readFileSync(`dist/${path}`))
    .digest("base64"),
}));

export const version = createHash("sha256").update(JSON.stringify(expectedCache)).digest("base64");
