import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { Browser } from "@playwright/test";
import { build, mergeConfig } from "vite";
import type { Inventory } from "../../src/vision/client";
import { bundleWorker, candidate } from "../../tools/landmarks";
import { staticApp } from "../../vite.config";
import { cases } from "../evaluation/cases";
import { release } from "../staticFiles";

export const samples = [...cases()].filter((sample) => sample.suggestion !== undefined);
const colorControl = [...cases()].filter(
  (sample) =>
    sample.split === "calibration" && sample.age === "Adult" && sample.variant === "color",
);

export async function drawings(browser: Browser) {
  // Rasterize before the fixture starts. Its policy allows neither SVG data
  // URLs nor network loads, and the fixture cannot accept files or paste.
  const page = await browser.newPage();
  try {
    await page.context().setOffline(true);
    return await page.evaluate(
      async (samples) => {
        const drawings = [];
        for (const { name, svg } of samples) {
          const image = new Image();
          image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 600;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Missing fixture surface");
          ctx.drawImage(image, 0, 0);
          drawings.push({ name, png: canvas.toDataURL().split(",")[1] });
        }
        return drawings;
      },
      [...samples, ...colorControl].map(({ split, age, variant, svg }) => ({
        name: `${split} ${age} ${variant}`,
        svg,
      })),
    );
  } finally {
    await page.close();
  }
}

export async function fixture(browser: Browser, real: boolean) {
  const assets = new Map<string, Buffer>();
  function asset(path: string, bytes: Buffer) {
    assets.set(path, bytes);
    return { path, hash: createHash("sha256").update(bytes).digest("base64") };
  }
  const bytes = (file: string) => (real ? candidate(file) : Buffer.from(`double:${file}`));
  const script = await bundleWorker(real ? undefined : resolve("tests/landmarks/double.ts"));
  const binary = {
    wasm: asset("ort.wasm", bytes("ort-wasm-simd-threaded.wasm")),
    detector: asset("blazeface.onnx", bytes("blazeface.onnx")),
    mesh: asset("mesh.onnx", bytes("mesh.onnx")),
  };
  const rendered = await drawings(browser);
  return async (dir: string, label: string) => {
    // Change worker bytes, not the pinned graphs, for the update rehearsal.
    const inventory: Inventory = {
      ...binary,
      worker: asset("landmarks.js", Buffer.concat([script, Buffer.from(`\n// ${label}\n`)])),
    };
    const files = Object.fromEntries(
      [...assets.keys()].map((path) => [
        path,
        path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
      ]),
    );
    const model = createHash("sha256").update(JSON.stringify(inventory)).digest("base64");
    await build(
      mergeConfig(staticApp({ model, files }), {
        configFile: false,
        logLevel: "error",
        define: {
          modelId: JSON.stringify(model),
          drawings: JSON.stringify(rendered),
          inventory: JSON.stringify(inventory),
        },
        plugins: [
          {
            name: "drawing-fixture",
            transformIndexHtml: {
              order: "pre",
              handler: (html: string) =>
                html
                  .replace("/src/main.tsx", "/tests/landmarks/fixture.tsx")
                  .replace(/<title>.*<\/title>/, `<title>${label}</title>`),
            },
            generateBundle(this: { emitFile(file: object): void }) {
              for (const [fileName, source] of assets)
                this.emitFile({ type: "asset", fileName, source });
            },
          },
        ],
        build: { outDir: dir },
      }),
    );
    return release(dir, model, files);
  };
}
