import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { build } from "vite";

export function candidate(name: string) {
  const { candidate } = JSON.parse(readFileSync("tools/models/assets.json", "utf8"));
  const bytes = readFileSync(`.models/candidate/${name}`);
  if (createHash("sha256").update(bytes).digest("hex") !== candidate[name])
    throw new Error(`Unverified candidate: ${name}`);
  return bytes;
}

export async function bundleWorker(substitute?: string) {
  // A virtual module avoids copying the adjacent WASM for ORT's unused URL fallbacks.
  const runtime = substitute ? undefined : candidate("ort.wasm.bundle.min.mjs");
  const output = await build({
    configFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "landmark-runtime",
        resolveId(id) {
          if (id === "picproper-ort") return substitute ?? "\0verified-runtime";
        },
        load(id) {
          if (id === "\0verified-runtime") return runtime?.toString();
        },
      },
    ],
    build: {
      write: false,
      target: "esnext",
      lib: { entry: "src/vision/worker.ts", formats: ["es"] },
    },
  });
  const result = Array.isArray(output) ? output[0] : output;
  if (!result || !("output" in result) || result.output.length !== 1)
    throw new Error("Expected one worker");
  const chunk = result.output[0];
  if (chunk.imports.length || chunk.dynamicImports.length || chunk.code.length > 200_000)
    throw new Error("Unexpected worker dependencies");
  return Buffer.from(chunk.code);
}
