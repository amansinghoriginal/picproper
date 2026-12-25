import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

export function release(
  dir: string,
  model: string | null = null,
  extra: Record<string, string> = {},
) {
  const built = readdirSync(`${dir}/assets`);
  function asset(pattern: RegExp) {
    const matches = built.filter((file) => pattern.test(file));
    if (matches.length !== 1) throw new Error(`Expected one production asset for ${pattern}`);
    return `assets/${matches[0]}`;
  }

  // Check the independent build output, not the worker's description of its own cache.
  const script = asset(/^index-[\w-]+\.js$/);
  const style = asset(/^index-[\w-]+\.css$/);
  const mark = asset(/^mark-[\w-]+\.svg$/);
  const staticFiles = new Map([
    ["index.html", "text/html; charset=utf-8"],
    [script, "text/javascript"],
    [style, "text/css"],
    [mark, "image/svg+xml"],
    ["manifest.webmanifest", "application/manifest+json"],
    ["picproper-192.png", "image/png"],
    ["picproper-512.png", "image/png"],
    ["help.html", "text/html; charset=utf-8"],
    ["privacy.html", "text/html; charset=utf-8"],
    ["about.html", "text/html; charset=utf-8"],
    ...Object.entries(extra),
  ]);

  const expectedCache = [...staticFiles].map(([path, type]) => ({
    path,
    type,
    hash: createHash("sha256")
      .update(readFileSync(`${dir}/${path}`))
      .digest("base64"),
  }));

  const version = createHash("sha256")
    .update(
      JSON.stringify({
        profile: { id: "us/passport/print", revision: 1 },
        model,
        assets: expectedCache,
      }),
    )
    .digest("base64");
  return { dir, script, style, mark, staticFiles, expectedCache, version };
}

function alphaRelease() {
  const files: Record<string, string> = {};
  function asset(path: string) {
    files[path] = path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
    const hash = createHash("sha256")
      .update(readFileSync(`dist-alpha/${path}`))
      .digest("base64");
    return { path, hash };
  }
  const inventory = {
    wasm: asset("ort-wasm-simd-threaded.wasm"),
    detector: asset("blazeface.onnx"),
    mesh: asset("mesh.onnx"),
    worker: asset("landmarks.js"),
  };
  const model = createHash("sha256").update(JSON.stringify(inventory)).digest("base64");
  return release("dist-alpha", model, files);
}

export const current = process.env.PICPROPER_ALPHA_TEST === "1" ? alphaRelease() : release("dist");
export const { script, style, mark, staticFiles } = current;
