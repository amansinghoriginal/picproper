import { createHash } from "node:crypto";
import { defineConfig, mergeConfig } from "vite";
import type { Inventory } from "./src/vision/client.ts";
import { bundleWorker, candidate } from "./tools/landmarks.ts";
import { staticApp } from "./vite.config.ts";

export default defineConfig(async () => {
  const assets = new Map<string, Buffer>();
  function asset(path: string, bytes = candidate(path)) {
    assets.set(path, bytes);
    return { path, hash: createHash("sha256").update(bytes).digest("base64") };
  }
  const inventory: Inventory = {
    wasm: asset("ort-wasm-simd-threaded.wasm"),
    detector: asset("blazeface.onnx"),
    mesh: asset("mesh.onnx"),
    worker: asset("landmarks.js", await bundleWorker()),
  };
  const model = createHash("sha256").update(JSON.stringify(inventory)).digest("base64");
  // The worker is cached as data, never imported by URL.
  const files = Object.fromEntries(
    [...assets.keys()].map((path) => [
      path,
      path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
    ]),
  );
  return mergeConfig(
    staticApp({ model, files, inventory }),
    defineConfig({
      build: { outDir: "dist-alpha" },
      plugins: [
        {
          name: "alpha-assets",
          generateBundle() {
            for (const [fileName, source] of assets)
              this.emitFile({ type: "asset", fileName, source });
          },
        },
      ],
    }),
  );
});
