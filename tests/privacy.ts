import { type BrowserContext, expect, type Page, type Request } from "@playwright/test";
import { marker } from "./charts";
import { observePrivacy } from "./observePrivacy";
import { current, mark, script, staticFiles, style } from "./staticFiles";

export const root = "http://127.0.0.1:4173/";
export const subpath = "http://127.0.0.1:4174/picproper/";

export async function probeCompressor(page: Page, url: string) {
  const [worker] = page.workers();
  if (!worker) throw new Error("No compression worker");
  const directives = await worker.evaluate(
    (url) =>
      new Promise<string[]>((resolve) => {
        const denied = new Set<string>();
        self.addEventListener("securitypolicyviolation", (event) => {
          denied.add(event.effectiveDirective);
          if (denied.size === 2) resolve([...denied]);
        });
        void fetch(url).catch(() => {});
        try {
          Reflect.get(self, "importScripts")(url);
        } catch {
          // The policy events, not an exception or a failed request, are the evidence.
        }
      }),
    url,
  );
  expect(directives.sort()).toEqual(["connect-src", "script-src-elem"]);
}

export function watchDownloadUrls(page: Page) {
  return page.evaluateHandle(() => {
    const active = new Set<string>();
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = (file) => {
      const url = createObjectURL(file);
      active.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      active.delete(url);
      revokeObjectURL(url);
    };
    return active;
  });
}

function startupFiles(url: string) {
  return new Map([
    [url, "document"],
    [url + script, "script"],
    [url + style, "stylesheet"],
    [url + mark, "image"],
  ]);
}

export async function inspect(page: Page, url: string, versions = [current]) {
  // Return categories only, never storage contents, URLs, filenames or log messages.
  const leaks = await page.evaluate(
    async ({ url, marker, versions }) => {
      const leaks: string[] = [];
      if (location.href !== url) leaks.push("URL");
      if (window.name || history.state !== null) leaks.push("navigation state");
      if (document.body.textContent?.includes(marker)) leaks.push("private text");
      for (const input of document.querySelectorAll<HTMLInputElement>("input[type=file]")) {
        if (input.value) leaks.push("file selection");
      }
      if (localStorage.length) leaks.push("local storage");
      if (sessionStorage.length) leaks.push("session storage");
      const worker = navigator.serviceWorker.controller;
      if (worker?.state !== "activated" || worker.scriptURL !== `${url}sw.js`)
        leaks.push("service worker");
      const names = await caches.keys();
      if (names.length !== versions.length) leaks.push("cache name");
      for (const [index, { version, expectedCache }] of versions.entries()) {
        if (index === 0) {
          expectedCache.push({
            path: "active-build.json",
            type: "application/json",
            hash: version,
          });
        }
        const name = `picproper:${location.pathname}:${version}`;
        if (!names.includes(name)) {
          leaks.push("cache name");
          continue;
        }
        const cache = await window.inspectCache(name);
        const keys = await cache.keys();
        if (keys.length !== expectedCache.length) leaks.push("cache inventory");
        await Promise.all(
          expectedCache.map(async ({ path, type, hash }) => {
            const key = keys.find((key) => key.url === url + path);
            const file = key && (await cache.match(key));
            if (
              !file ||
              key.method !== "GET" ||
              [...key.headers].length ||
              file.headers.get("Content-Type") !== type ||
              [...file.headers].length !== 1 ||
              file.status !== 200
            ) {
              leaks.push("cache metadata");
              return;
            }
            const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
            if (btoa(String.fromCharCode(...new Uint8Array(digest))) !== hash)
              leaks.push("cache contents");
          }),
        );
      }
      if ((await indexedDB.databases()).length) leaks.push("database");
      return leaks;
    },
    { url, marker, versions },
  );
  if ((await page.context().cookies()).length) leaks.push("cookie");
  return leaks;
}

/** Start in a fresh context. Call check after each operation and close before disposal. */
export async function openPrivate(
  context: BrowserContext,
  url: string,
  offline = false,
  workerSetup = "",
) {
  const files = startupFiles(url);
  const missing = new Set<string>();
  const failures = new Set<string>();
  let starting = false;
  let leaving = false;
  let workerUrl: string | undefined;
  let blobRequest: string | undefined;
  // Only WebKit presents the in-memory worker script as an intercepted XHR.
  const workerBlob = (request: Request) =>
    context.browser()?.browserType().name() === "webkit" &&
    request.resourceType() === "xhr" &&
    request.url().startsWith(`blob:${new URL(url).origin}/`);
  function offlineStartup(request: Request) {
    const type = request.resourceType();
    if (request.url() === `${url}sw.js`) {
      return (
        (type === "script" && !!request.serviceWorker()) ||
        (type === "xhr" && context.browser()?.browserType().name() === "webkit")
      );
    }
    if (request.url() === `${url}manifest.webmanifest` && ["manifest", "other"].includes(type))
      return true;
    return (
      type === "fetch" &&
      request.serviceWorker()?.url() === `${url}sw.js` &&
      request.url().startsWith(url) &&
      staticFiles.has(request.url().slice(url.length))
    );
  }
  const allowed = (request: Request) =>
    starting &&
    request.method() === "GET" &&
    !request.redirectedFrom() &&
    (files.get(request.url()) === request.resourceType() ||
      workerBlob(request) ||
      offlineStartup(request));

  context.on("request", (request) => {
    if (!allowed(request)) failures.add("unexpected request");
    else if (workerBlob(request)) {
      if (blobRequest) failures.add("extra Blob request");
      blobRequest = request.url();
    } else if (files.get(request.url()) === request.resourceType()) missing.delete(request.url());
  });
  context.on("requestfailed", () => failures.add("failed request"));
  context.on("response", (response) => {
    if (!response.ok()) failures.add("unexpected response");
  });
  await context.route("**/*", (route) =>
    allowed(route.request()) ? route.continue() : route.abort(),
  );
  await context.routeWebSocket("**/*", (socket) => {
    failures.add("socket");
    return socket.close();
  });
  context.on("weberror", () => failures.add("page error"));
  context.on("console", (message) => {
    // Firefox can emit this exact diagnostic on constructing DecompressionStream.
    if (
      !starting &&
      context.browser()?.browserType().name() === "firefox" &&
      message.type() === "warning" &&
      message.text() ===
        `[JavaScript Warning: "The execution of microtasks on this page was reordered to avoid unsafe execution." {file: "${url}" line: 0}]`
    )
      return;
    if (message.text() === "Blocked by CSP") failures.add("policy violation");
    else if (message.text() === "Connection attempt") failures.add("connection attempt");
    else if (message.text() === "Storage operation") failures.add("storage operation");
    else failures.add("console");
  });
  await context.addInitScript(observePrivacy, workerSetup);

  const page = await context.newPage();
  page.on("worker", (worker) => {
    if (!starting || workerUrl || !worker.url().startsWith(`blob:${new URL(url).origin}/`))
      failures.add("unexpected worker");
    workerUrl = worker.url();
  });
  context.on("page", () => failures.add("extra page"));
  page.on("framenavigated", (frame) => {
    if (frame.url() !== url && !(leaving && frame.url() === "about:blank")) failures.add("URL");
  });

  function assertClean() {
    if (failures.size) throw new Error(`Privacy check failed: ${[...failures].join(", ")}`);
  }

  async function check() {
    for (const leak of await inspect(page, url)) failures.add(leak);
    assertClean();
  }

  async function start() {
    starting = true;
    workerUrl = blobRequest = undefined;
    for (const file of files.keys()) missing.add(file);
    await page.goto(url);
    await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
    starting = false;
    if (missing.size) failures.add("missing startup file");
    if (blobRequest && blobRequest !== workerUrl) failures.add("unexpected Blob request");
    const audit = await page.evaluate(() => window.workerAudit);
    if (!workerUrl || !audit?.revoked || (!workerSetup && (!audit.ready || audit.stopped))) {
      failures.add("worker startup");
    }
    // Selection also works after a failed optional setup. Require a positive
    // startup result AND independently verify the exact cache before disconnecting.
    if (
      !(await page.evaluate(() =>
        document
          .querySelector("dialog [aria-live]")
          ?.textContent?.startsWith("Ready to reopen offline"),
      ))
    )
      failures.add("offline preparation");
    await check();
    if (offline) await context.setOffline(true);
    expect(await page.evaluate(() => navigator.onLine)).toBe(!offline);
    await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
    if (offline) await check();
  }

  await start();

  // Browser teardown can drop CSP events. Exercise these handlers separately:
  // the synthetic event resets the session and must not precede a real exit.
  async function simulatePagehide() {
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await check();
  }

  async function close(afterExit?: () => void) {
    await check();
    leaving = true;
    await page.goto("about:blank");
    leaving = false;
    assertClean();
    afterExit?.();
    if (offline) await context.setOffline(false);
    await start();
    await page.close();
    assertClean();
  }

  return { page, check, simulatePagehide, close };
}
