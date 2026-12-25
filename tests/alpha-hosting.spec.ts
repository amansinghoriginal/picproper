import { cpSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { checkHostedFile, serveBuild } from "./offlineServer";
import { current, release } from "./staticFiles";

const candidate = process.env.PICPROPER_ALPHA_DIR;
const modelFiles = {
  "ort-wasm-simd-threaded.wasm": "application/wasm",
  "blazeface.onnx": "application/octet-stream",
  "mesh.onnx": "application/octet-stream",
  "landmarks.js": "application/octet-stream",
};

// Give the manual editor four inert cache entries. Never edit a supplied candidate.
function fixture(dir: string) {
  cpSync(current.dir, dir, { recursive: true });
  for (const name of Object.keys(modelFiles)) writeFileSync(`${dir}/${name}`, `fixture:${name}`);
  for (const path of current.staticFiles.keys()) {
    if (!path.endsWith(".html")) continue;
    const html = readFileSync(`${dir}/${path}`, "utf8");
    writeFileSync(
      `${dir}/${path}`,
      html.replace("<head>", '<head><meta name="robots" content="noindex">'),
    );
  }
  const { version, expectedCache } = release(dir, null, modelFiles);
  const worker = readFileSync(`${dir}/sw.js`, "utf8");
  writeFileSync(
    `${dir}/sw.js`,
    worker.replace(/^const build = (.*);/, (_, json) => {
      const build = { ...JSON.parse(json), version, assets: expectedCache };
      return `const build = ${JSON.stringify(build)};`;
    }),
  );
  return dir;
}

function staticSite(dir: string) {
  expect(lstatSync(dir).isDirectory()).toBe(true);
  expect(lstatSync(`${dir}/assets`).isDirectory()).toBe(true);
  const paths = [
    ...readdirSync(dir).filter((path) => path !== "assets"),
    ...readdirSync(`${dir}/assets`).map((path) => `assets/${path}`),
  ];
  for (const path of paths) {
    const entry = lstatSync(`${dir}/${path}`);
    expect(entry.isFile() && entry.nlink === 1).toBe(true);
  }
  const build = release(dir, null, modelFiles);
  // Unlike the cache, HTTP serves .js as JavaScript and includes both notice files.
  build.staticFiles.set("landmarks.js", "text/javascript");
  build.staticFiles.set("THIRD-PARTY-NOTICES.md", "text/markdown");
  build.staticFiles.set("ROLLDOWN-NOTICE.txt", "text/plain");
  expect(paths.sort()).toEqual(["sw.js", ...build.staticFiles.keys()].sort());
  return build;
}

test.use({ trace: "off", video: "off", screenshot: "off" });

test(`alpha host: ${candidate === undefined ? "synthetic fixture" : "existing candidate"} at a dedicated root`, async ({
  page,
  context,
}, info) => {
  const site = staticSite(candidate ?? fixture(info.outputPath("site")));
  const host = await serveBuild("/");
  const { url, control } = host;
  try {
    host.publish(site);
    control.cacheControl = "max-age=600";
    const files = new Map(site.staticFiles);
    files.set("", "text/html");
    files.set("sw.js", "text/javascript");
    for (const [path, type] of files) await checkHostedFile(url, site.dir, path, type);
    for (const path of [
      "src/main.tsx",
      "tests/landmarks/",
      ".models/",
      "model-source.zip",
      "ort.wasm.bundle.min.mjs",
    ]) {
      expect((await fetch(url + path, { redirect: "error" })).status).toBe(404);
    }

    const wasm = "ort-wasm-simd-threaded.wasm";
    control.contentTypes.set(wasm, "text/plain");
    await expect(checkHostedFile(url, site.dir, wasm, "application/wasm")).rejects.toThrow("MIME:");
    control.contentTypes.clear();
    control.cacheControl = "max-age=31536000, immutable";
    await expect(checkHostedFile(url, site.dir, "sw.js", "text/javascript")).rejects.toThrow(
      "cache:",
    );
    control.cacheControl = "max-age=600";

    const before = control.requests;
    let unexpected = 0;
    context.on("request", (request) => {
      if (!request.url().startsWith(url) && !request.url().startsWith(`blob:${url}`)) unexpected++;
    });
    page.on("websocket", () => unexpected++);
    control.corrupt = "mesh.onnx";
    for (const path of ["help.html", "privacy.html", "about.html", ""]) {
      await page.goto(url + path);
      await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
        "content",
        /(^|[,\s])noindex([,\s]|$)/i,
      );
    }
    const status = page.locator("dialog [aria-live]");
    await expect(status).toContainText("Offline reopening unavailable");
    expect(control.corruptions).toBeGreaterThan(0);
    control.corrupt = "";
    await page.reload();
    await expect(status).toContainText("Ready to reopen offline", { timeout: 15000 });
    const cached = await page.evaluate(async (names) => {
      const record = await caches.match("active-build.json");
      if (!record) throw new Error("Missing active build");
      return {
        scope: (await navigator.serviceWorker.ready).scope,
        script: navigator.serviceWorker.controller?.scriptURL,
        model: (await record.json()).model,
        types: await Promise.all(
          names.map(async (name) => (await caches.match(name))?.headers.get("content-type")),
        ),
      };
    }, Object.keys(modelFiles));
    expect(cached.scope).toBe(url);
    expect(cached.script).toBe(`${url}sw.js`);
    expect(cached.types).toEqual(Object.values(modelFiles));
    if (candidate !== undefined) expect(cached.model).toMatch(/^[\w+/]{43}=$/);
    expect(control.traffic.slice(before)).not.toContain("unexpected");
    expect(control.credentials).toBe(false);
    expect(await context.cookies()).toEqual([]);
    expect(unexpected).toBe(0);

    // First deployment: no previous release to restore. Fresh clients must get no app.
    await page.close();
    control.withdrawn = true;
    for (const path of files.keys()) {
      const response = await fetch(url + path, { redirect: "error" });
      expect(response.status).toBe(410);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
    await host.stop();
    const installed = await context.newPage();
    const response = await installed.goto(url);
    expect(response?.headers()["cache-control"]).toBeUndefined();
    await expect(installed.locator("dialog [aria-live]")).toContainText("Ready to reopen offline", {
      timeout: 15000,
    });
    await expect(installed.getByRole("button", { name: "Choose a photo" })).toBeEnabled({
      timeout: 15000,
    });
  } finally {
    await host.stop();
  }
});
