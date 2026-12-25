import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { png } from "./charts";
import { serveBuild } from "./offlineServer";
import { alignSquareChart } from "./printTest";
import { probeCompressor } from "./privacy";
import { current } from "./staticFiles";

test.use({ trace: "off", video: "off", screenshot: "off" });

async function checkFiles(url: string) {
  const files = new Map([
    ["", "text/html"],
    ["index.html", "text/html"],
    ["help.html", "text/html"],
    ["privacy.html", "text/html"],
    ["about.html", "text/html"],
    [current.script, "application/javascript"],
    [current.style, "text/css"],
    [current.mark, "image/svg+xml"],
    ["manifest.webmanifest", "application/manifest+json"],
    ["picproper-192.png", "image/png"],
    ["picproper-512.png", "image/png"],
    ["sw.js", "application/javascript"],
  ]);
  for (const [path, type] of files) {
    const response = await fetch(url + path, { redirect: "error" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")?.split(";")[0]).toBe(type);
    expect(response.headers.get("cache-control")).toBe("max-age=600");
    expect(response.headers.has("content-security-policy")).toBe(false);
    expect(response.headers.has("service-worker-allowed")).toBe(false);
    const bytes = await readFile(`${current.dir}/${path || "index.html"}`);
    expect(bytes.equals(new Uint8Array(await response.arrayBuffer()))).toBe(true);
  }
  for (const path of ["src/main.tsx", "tests/evaluation/Adult.svg", "active-build.json"]) {
    expect((await fetch(url + path)).status).toBe(404);
  }
}

async function probePage(page: Page) {
  const directives = await page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const denied = new Set<string>();
        document.addEventListener("securitypolicyviolation", (event) => {
          denied.add(event.effectiveDirective);
          if (denied.size === 3) resolve([...denied]);
        });
        void fetch("./privacy-control").catch(() => {});
        new Image().src = "./privacy-control";
        try {
          new Worker("./privacy-control");
        } catch {
          // A browser may also throw synchronously. Require the policy event.
        }
      }),
  );
  expect(directives.sort()).toEqual(["connect-src", "img-src", "worker-src"]);
}

for (const base of ["/", "/picproper/"]) {
  test(`cacheable static files at ${base} enforce privacy without request interception`, async ({
    page,
    context,
    browserName,
  }) => {
    const host = await serveBuild(base);
    const { control, url } = host;
    control.cacheControl = "max-age=600";
    control.contentTypes.set("sw.js", "application/javascript");
    control.contentTypes.set(current.script, "application/javascript");
    try {
      await checkFiles(url);
      let requests = 0;
      context.on("request", () => requests++);
      page.on("websocket", () => requests++);
      for (const cold of [true, false]) {
        const before = control.requests;
        const response = await page.goto(url);
        await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
        requests = 0;
        const ready = control.requests;
        await expect(page.locator("dialog [aria-live]")).toContainText("Ready to reopen offline");
        expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(
          url,
        );
        expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(
          `${url}sw.js`,
        );
        expect(await page.evaluate(() => caches.keys())).toEqual([
          `picproper:${base}:${current.version}`,
        ]);
        if (cold) {
          expect(response?.headers()["cache-control"]).toBe("max-age=600");
          expect(control.traffic.slice(ready), "cold readiness").toEqual([]);
        } else {
          // The controlling worker reconstructs the response, dropping the host headers.
          expect(response?.headers()["cache-control"]).toBeUndefined();
          // Observe both the startup update() and the browser's delayed navigation
          // check before selecting. Do not exempt even sw.js once the edit starts.
          await expect
            .poll(() => control.traffic.slice(before))
            .toEqual(["worker check", "worker check"]);
        }

        const start = control.requests;
        await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
        await alignSquareChart(page);
        await page.getByRole("button", { name: "Use this photo" }).click();
        await page.getByRole("button", { name: "Help" }).click();
        await page.getByText("5. Print and trim").click();
        await expect(page.getByRole("dialog").getByText(/Measure the black line/)).toBeVisible();
        await page.keyboard.press("Escape");
        const downloading = page.waitForEvent("download");
        await page.getByRole("button", { name: "Save PNG" }).click();
        expect(await (await downloading).failure()).toBeNull();
        expect(requests).toBe(0);
        expect(control.traffic.slice(start), "edit and download").toEqual([]);

        await probePage(page);
        await probeCompressor(page, `${url}privacy-control`);
        // Only Chromium exposes the unmodified service worker to Playwright.
        if (browserName === "chromium") {
          const [worker] = context.serviceWorkers();
          expect(worker?.url()).toBe(`${url}sw.js`);
          const blocked = await worker?.evaluate(() => {
            const blocked = [];
            for (const api of ["fetch", "importScripts"]) {
              try {
                Reflect.get(self, api)("./privacy-control");
              } catch (error) {
                if (error instanceof Error && error.message === "No runtime connections")
                  blocked.push(api);
              }
            }
            return blocked;
          });
          expect(blocked).toEqual(["fetch", "importScripts"]);
        }
        expect(control.traffic.slice(start), "privacy controls").toEqual([]);
      }
    } finally {
      await host.stop();
    }
  });
}

test("a path limits worker control but only another origin separates storage", async ({
  page,
  context,
}) => {
  const app = await serveBuild("/picproper/");
  const other = await serveBuild("/");
  try {
    await page.goto(app.url);
    await expect(page.locator("dialog [aria-live]")).toContainText("Ready to reopen offline");
    const sibling = await context.newPage();
    for (const host of [app, other]) {
      // A plain error document stands in for an unrelated page, without serving extra files.
      const response = await sibling.goto(new URL("/unrelated/", host.url).href);
      expect(response?.status()).toBe(404);
      const state = await sibling.evaluate(async (url) => {
        const registrations = await navigator.serviceWorker.getRegistrations();
        return {
          controlled: !!navigator.serviceWorker.controller,
          registered: registrations.some((registration) => registration.scope === url),
          stored: !!(await caches.match(`${url}index.html`)),
        };
      }, app.url);
      expect(state).toEqual({ controlled: false, registered: host === app, stored: host === app });
    }
  } finally {
    await Promise.all([app.stop(), other.stop()]);
  }
});

test("incorrect service worker MIME type cannot earn offline readiness", async ({ page }) => {
  const host = await serveBuild("/picproper/");
  host.control.contentTypes.set("sw.js", "text/plain");
  try {
    await page.goto(host.url);
    await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
    await expect(page.locator("dialog [aria-live]")).toContainText("Offline reopening unavailable");
    expect(host.control.scriptChecks).toBeGreaterThan(0);
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
    const requests = host.control.requests;
    await probePage(page);
    await probeCompressor(page, `${host.url}privacy-control`);
    expect(host.control.requests).toBe(requests);
  } finally {
    await host.stop();
  }
});
