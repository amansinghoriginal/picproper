import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";
import { usPassportPrint } from "./src/profiles/usPassportPrint.ts";
import { identifySource, writePages } from "./tools/staticPages.tsx";

function digest(data: Buffer | string) {
  return createHash("sha256").update(data).digest("base64");
}

// Only the separate drawing fixture supplies an inventory. Neither Vite mode
// nor environment variables change the editor's policy or assets.
export function staticApp(fixture?: { model: string; files: Record<string, string> }) {
  const source = identifySource();
  return defineConfig({
    base: "./",
    define: { buildSource: JSON.stringify(source) },
    plugins: [
      {
        name: "startup-policy",
        apply: "build",
        transformIndexHtml() {
          return [
            {
              tag: "meta",
              injectTo: "head-prepend",
              attrs: {
                "http-equiv": "Content-Security-Policy",
                content: `default-src 'none'; script-src 'self'${fixture ? " 'wasm-unsafe-eval'" : ""}; style-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'none'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'`,
              },
            },
            {
              tag: "meta",
              injectTo: "head-prepend",
              attrs: { "http-equiv": "x-dns-prefetch-control", content: "off" },
            },
          ];
        },
        writeBundle({ dir }, bundle) {
          if (!dir) throw new Error("Missing build directory");
          function asset(pattern: RegExp) {
            const matches = Object.keys(bundle).filter((name) => pattern.test(name));
            if (matches.length !== 1 || !matches[0]) throw new Error(`Expected one ${pattern}`);
            return matches[0];
          }
          // Pin final bytes, including Vite's rewritten HTML. Never cache the whole public folder.
          const style = asset(/^assets\/index-[\w-]+\.css$/);
          const mark = asset(/^assets\/mark-[\w-]+\.svg$/);
          const files = {
            "index.html": "text/html; charset=utf-8",
            [asset(/^assets\/index-[\w-]+\.js$/)]: "text/javascript",
            [style]: "text/css",
            [mark]: "image/svg+xml",
            "manifest.webmanifest": "application/manifest+json",
            "picproper-192.png": "image/png",
            "picproper-512.png": "image/png",
            ...writePages(dir, source, style, mark),
            ...fixture?.files,
          };
          const assets = Object.entries(files).map(([path, type]) => ({
            path,
            type,
            hash: digest(readFileSync(join(dir, path))),
          }));
          const { id, version: revision } = usPassportPrint;
          const model = fixture?.model ?? null;
          const manifest = { profile: { id, revision }, model, assets };
          const version = digest(JSON.stringify(manifest));
          const worker = readFileSync("tools/offline-worker.js", "utf8");
          writeFileSync(
            join(dir, "sw.js"),
            `const build = ${JSON.stringify({ version, ...manifest })};\nconst supportedModel = ${JSON.stringify(model)};\n${worker}`,
          );
        },
      },
    ],
    build: {
      // Startup CSP permits local files, not data URLs. Keep that true regardless
      // of whether Vite processes the favicon or its matching UI import first.
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      license: { fileName: "THIRD-PARTY-NOTICES.md" },
    },
  });
}

export default staticApp();
