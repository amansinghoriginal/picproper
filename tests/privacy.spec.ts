import { setTimeout } from "node:timers/promises";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { marker, png } from "./charts";
import { observePrivacy } from "./observePrivacy";
import { serveBuild } from "./offlineServer";
import { openPrivate, root, subpath, watchDownloadUrls } from "./privacy";

test.use({ trace: "off", video: "off", screenshot: "off" });

async function select(page: Page) {
  await page.locator("input[type=file]").setInputFiles(png());
  await expect(page.getByRole("button", { name: /start over/i })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
}

function selectedChart(page: Page) {
  return page.evaluateHandle(() => {
    const chart = [...document.querySelectorAll("canvas")].find(
      (canvas) => canvas.width === 96 && canvas.height === 64,
    );
    if (!chart) throw new Error("Missing synthetic photo");
    return chart;
  });
}

async function reset(page: Page) {
  await page.getByRole("button", { name: /start over/i }).click();
  await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(0);
}

async function review(page: Page) {
  for (const direction of ["Left", "Right", "Up", "Down"]) {
    await page.keyboard.press(`Shift+Arrow${direction}`);
    await page.keyboard.press("Enter");
  }
  await page.getByRole("button", { name: "Confirm four points" }).click();
  await expect(page.getByRole("button", { name: "Use anyway" })).toBeVisible();
}

async function saveManually(page: Page) {
  await select(page);
  await review(page);
  await page.getByRole("button", { name: "Use anyway" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save PNG" }).click();
  expect(await (await downloading).failure()).toBeNull();
}

async function failNativeDecode(page: Page) {
  const previous = await selectedChart(page);
  // Let validation see a valid PNG. Only the next native decode gets empty bytes.
  const probe = await page.evaluateHandle(() => {
    const decode = window.createImageBitmap;
    const result = { rejected: false };
    window.createImageBitmap = async () => {
      window.createImageBitmap = decode;
      try {
        return await window.createImageBitmap(new Blob([], { type: "image/png" }));
      } catch (error) {
        result.rejected = error instanceof DOMException && error.name === "InvalidStateError";
        throw error;
      }
    };
    return result;
  });
  await page.locator("input[type=file]").setInputFiles(png(1, 128, 96));
  await expect(page.getByRole("alert")).toContainText("fresh copy");
  expect(await probe.jsonValue()).toEqual({ rejected: true });
  expect(await previous.evaluate((canvas) => canvas.isConnected && canvas.width === 96)).toBe(true);
}

test("rejects a lookalike startup file before it can load", async ({ context }) => {
  await context.addInitScript(() => {
    new Image().src = "./assets/mark-not-the-build.svg";
  });
  await expect(openPrivate(context, root)).rejects.toThrow("unexpected request");
});

test("a controlling worker can still report installing before it activates", async ({
  context,
}) => {
  await context.addInitScript(() => {
    if (location.protocol === "about:") return;
    const workers = navigator.serviceWorker;
    workers.addEventListener("controllerchange", () => {
      const worker = workers.controller;
      if (!worker) return;
      let queued = false;
      Object.defineProperty(worker, "state", {
        configurable: true,
        get() {
          if (!queued) {
            queued = true;
            queueMicrotask(() => {
              Reflect.deleteProperty(worker, "state");
              worker.dispatchEvent(new Event("statechange"));
            });
          }
          return "installing";
        },
      });
    });
  });
  const { page, check } = await openPrivate(context, subpath, true);
  await select(page);
  await check();
});

test("cold registration does not spend the cache preparation budget", async ({ context }) => {
  await context.addInitScript(() => {
    if (location.protocol === "about:") return;
    const workers = navigator.serviceWorker;
    const register = workers.register.bind(workers);
    workers.register = async (...args) => {
      // Registration can settle after three seconds with a healthy controller.
      const [registration] = await Promise.all([
        register(...args),
        new Promise((resolve) => window.setTimeout(resolve, 3100)),
      ]);
      return registration;
    };
  });
  const { page, check } = await openPrivate(context, subpath, true);
  await select(page);
  await check();
});

test("a verified cache alone cannot stand in for a successful startup acknowledgement", async ({
  context,
}) => {
  const host = await serveBuild("/picproper/");
  try {
    host.control.worker = `
      self.addEventListener("message", ({ data, ports }) => {
        if (data.action !== "prepare") return;
        const send = ports[0].postMessage.bind(ports[0]);
        ports[0].postMessage = () => send(false);
      });
      ${host.control.worker}`;
    await expect(openPrivate(context, host.url, true)).rejects.toThrow(
      /^Privacy check failed: offline preparation$/,
    );
    const [page] = context.pages();
    expect(await page?.evaluate(() => navigator.onLine)).toBe(true);
  } finally {
    await host.stop();
  }
});

test("rejects a request even when the browser blocks it", async ({ context }) => {
  const { page, check } = await openPrivate(context, root);
  await select(page);
  const directive = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        document.addEventListener(
          "securitypolicyviolation",
          (event) => resolve(event.effectiveDirective),
          { once: true },
        );
        void fetch("./privacy-control").catch(() => {});
      }),
  );
  expect(directive).toBe("connect-src");
  await expect(check()).rejects.toThrow("policy violation");
});

test("detects a denied connection before the worker can report startup failure", async ({
  context,
}) => {
  const failing = `
    const send = self.postMessage.bind(self);
    self.postMessage = () => {};
    self.addEventListener("securitypolicyviolation", () => send(null), { once: true });
    void fetch("${subpath}privacy-control").catch(() => {});
  `;
  const report = await openPrivate(context, subpath, false, failing).then(
    () => "",
    (error: Error) => error.message,
  );
  expect(report).toContain("connection attempt");
  expect(report).toContain("policy violation");
  expect(report).not.toContain("unexpected request");
});

test("the active worker cannot fetch or import even from this origin", async ({ context }) => {
  const { page, check } = await openPrivate(context, root);
  await select(page);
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
    `${root}privacy-control`,
  );
  expect(directives.sort()).toEqual(["connect-src", "script-src-elem"]);
  const report = await check().then(
    () => "",
    (error: Error) => error.message,
  );
  expect(report).toContain("connection attempt");
  expect(report).toContain("policy violation");
  expect(report).not.toContain("unexpected request");
});

test("unresponsive startup gates selection, then falls back without retrying offline", async ({
  context,
}) => {
  const created = context.waitForEvent("page");
  const opening = openPrivate(context, subpath, true, "self.postMessage = () => {};");
  const page = await created;
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeDisabled();
  await expect(page.locator("input[type=file]")).toBeDisabled();
  const { check, close } = await opening;
  expect(await page.evaluate(() => window.workerAudit)).toMatchObject({
    stopped: true,
    ready: false,
  });
  await saveManually(page);
  await reset(page);
  await check();
  await close();
});

test("manual save survives a host that disallows Blob workers", async ({ page, context }) => {
  await page.addInitScript(observePrivacy, "");
  await page.route(root, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": "worker-src 'none'" },
    });
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      if (event.effectiveDirective === "worker-src") document.title = "Worker blocked";
    });
  });
  await page.goto(root);
  await expect(page).toHaveTitle("Worker blocked");
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
  // Registration can raise the first violation before Firefox reports the
  // blocked Blob worker's close event. It must never become ready or do work.
  await expect.poll(() => page.workers().length).toBe(0);
  await context.setOffline(true);
  await saveManually(page);
  expect(await page.evaluate(() => window.workerAudit)).toMatchObject({
    ready: false,
    revoked: true,
    replies: 0,
  });
});

test("a worker error during export settles on local compression", async ({ context }) => {
  const { page, check, close } = await openPrivate(context, root);
  const [worker] = page.workers();
  if (!worker) throw new Error("No compression worker");
  await worker.evaluate(() => Reflect.deleteProperty(self, "CompressionStream"));
  await saveManually(page);
  expect(await page.evaluate(() => window.workerAudit)).toMatchObject({
    stopped: true,
    replies: 0,
  });
  await check();
  await close();
});

for (const interruption of ["reset", "pagehide"]) {
  test(`${interruption} cancels stalled compression without retry or verification`, async ({
    context,
  }) => {
    const { page, check, simulatePagehide } = await openPrivate(
      context,
      interruption === "reset" ? subpath : root,
    );
    const [worker] = page.workers();
    if (!worker) throw new Error("No compression worker");
    await worker.evaluate(() => {
      Response.prototype.arrayBuffer = () => {
        Reflect.set(self, "stalled", true);
        return new Promise(() => {});
      };
    });
    await select(page);
    await review(page);
    const work = await page.evaluateHandle(() => {
      const counts = { retries: 0, decodes: 0 };
      window.CompressionStream = new Proxy(CompressionStream, {
        construct(target, args) {
          counts.retries++;
          return Reflect.construct(target, args);
        },
      });
      window.createImageBitmap = new Proxy(createImageBitmap, {
        apply(target, receiver, args) {
          counts.decodes++;
          return Reflect.apply(target, receiver, args);
        },
      });
      return counts;
    });
    await page.getByRole("button", { name: "Use anyway" }).click();
    await expect.poll(() => worker.evaluate(() => Reflect.get(self, "stalled"))).toBe(true);
    if (interruption === "reset") await reset(page);
    else await simulatePagehide();
    await expect.poll(() => page.workers().length).toBe(0);
    await check();
    expect(await work.jsonValue()).toEqual({ retries: 0, decodes: 0 });
    expect(await page.evaluate(() => window.workerAudit.replies)).toBe(0);
    await saveManually(page);
    await check();
  });
}

test("rejects an attempted exit beacon", async ({ context }) => {
  const { page, simulatePagehide } = await openPrivate(context, root);
  await select(page);
  await reset(page);
  await page.evaluate(() => {
    window.addEventListener("pagehide", () => navigator.sendBeacon("./privacy-control"));
  });
  await expect(simulatePagehide()).rejects.toThrow("policy violation");
});

test("detects blocked traffic, transient storage and logs at download time", async ({
  context,
}) => {
  const { page, check } = await openPrivate(context, subpath, true);
  await select(page);
  await review(page);
  await page.getByRole("button", { name: "Use anyway" }).click();
  const save = page.getByRole("button", { name: "Save PNG" });
  await expect(save).toBeEnabled();
  await check();
  const control = await page.evaluateHandle((tag) => {
    const blocked = new Promise<void>((resolve) => {
      document.addEventListener("securitypolicyviolation", () => resolve(), { once: true });
    });
    HTMLAnchorElement.prototype.click = () => {
      console.log(tag);
      sessionStorage.setItem("test", tag);
      sessionStorage.clear();
      void fetch("./privacy-control").catch(() => {});
    };
    return { blocked };
  }, marker);
  await save.click();
  await control.evaluate(({ blocked }) => blocked);
  const report = await check().then(
    () => "",
    (error: Error) => error.message,
  );
  for (const category of ["policy violation", "storage operation", "console"]) {
    expect(report).toContain(category);
  }
  expect(report).not.toContain(marker);
});

test("rejects a photo-dependent write during real navigation", async ({ context }) => {
  const { page, close } = await openPrivate(context, root);
  await select(page);
  const chart = await selectedChart(page);
  await chart.evaluate((canvas, tag) => {
    window.addEventListener("beforeunload", () => {
      if (canvas.width && canvas.height) sessionStorage.photo = tag;
    });
  }, marker);
  await expect(close()).rejects.toThrow("session storage");
});

test("rejects a storage write even if it is immediately cleared", async ({ context }) => {
  const { page, check } = await openPrivate(context, root);
  await page.evaluate((tag) => {
    localStorage.setItem("photo", tag);
    localStorage.clear();
  }, marker);
  await expect(check()).rejects.toThrow("storage operation");
});

test("rejects private state and logs without reporting the marker", async ({ context }) => {
  const { page, check } = await openPrivate(context, root);
  await context.addCookies([{ url: root, name: "photo", value: marker, httpOnly: true }]);
  await page.evaluate(async (tag) => {
    history.replaceState(null, "", `#${tag}`);
    history.replaceState(null, "", location.pathname);
    console.log(tag);
    localStorage.setItem("photo", tag);
    sessionStorage.setItem("photo", tag);
    await caches.open(tag);
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(tag);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(new Error("Database control failed"));
    });
  }, marker);
  const report = await check().then(
    () => "",
    (error: Error) => error.message,
  );
  for (const channel of [
    "URL",
    "console",
    "local storage",
    "session storage",
    "cache",
    "database",
    "cookie",
  ]) {
    expect(report).toContain(channel);
  }
  expect(report).not.toContain(marker);
});

async function observedHost(context: BrowserContext, base: string) {
  const host = await serveBuild(base);
  // Firefox and WebKit do not expose every worker request to Playwright. Watch
  // both the original fetch captured by the worker and its blocked runtime APIs.
  const observe = `(${observePrivacy})("");`;
  host.control.worker = `${observe}\n${host.control.worker}\n${observe}`;
  await context.addInitScript(() => {
    if (location.protocol === "about:") return;
    const signals = new BroadcastChannel("worker-privacy");
    signals.onmessage = ({ data }) => {
      if (window.workerAudit?.ready) console.error(data);
    };
  });
  return host;
}

test("the active service worker rejects and reports even blocked runtime attempts", async ({
  context,
}) => {
  const host = await observedHost(context, "/picproper/");
  try {
    host.control.worker += `
      self.addEventListener("message", (event) => {
        if (event.data !== "probe") return;
        let denied = 0;
        for (const api of ["fetch", "importScripts"]) {
          try { self[api]("./privacy-control"); }
          catch (error) { if (error.message === "No runtime connections") denied++; }
        }
        event.ports[0].postMessage(denied);
      });
    `;
    const { page, check } = await openPrivate(context, host.url);
    await select(page);
    const requests = host.control.requests;
    const blocked = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = ({ data }) => resolve(data);
          navigator.serviceWorker.controller?.postMessage("probe", [channel.port2]);
        }),
    );
    expect(blocked).toBe(2);
    await expect(check()).rejects.toThrow("connection attempt");
    expect(host.control.requests).toBe(requests);
  } finally {
    await host.stop();
  }
});

test("connected and disconnected production sessions stay private through exit", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  // Isolate each mount and network mode but overlap the four real-time idle windows.
  const cases = await Promise.all(
    ["/", "/picproper/"].flatMap((base) =>
      [false, true].map(async (offline) => {
        const context = await browser.newContext();
        const host = await observedHost(context, base);
        return { host, offline, context };
      }),
    ),
  );
  try {
    const sessions = await Promise.all(
      cases.map(async ({ host, offline, context }) => {
        const session = await openPrivate(context, host.url, offline);
        const requests = host.control.requests;
        const { page, check } = session;
        const urls = await watchDownloadUrls(page);
        const age = offline ? "Baby" : "Child";
        await page.getByRole("radio", { name: age }).check();
        await expect(page.getByRole("status")).toContainText(
          offline ? "Closed eyes" : "no one else",
        );
        await select(page);
        await check();
        await page.locator("input[type=file]").setInputFiles(png(1, 96, 64, true));
        await expect(page.getByRole("alert")).toContainText("fresh copy");
        await expect(page.getByRole("button", { name: /start over/i })).toBeVisible();
        await check();
        await select(page);
        await failNativeDecode(page);
        await check();
        await select(page);
        await review(page);
        await check();
        await page.getByRole("button", { name: "Use anyway" }).click();
        const save = page.getByRole("button", { name: "Save PNG" });
        await expect(save).toBeEnabled();
        await check();
        await page.getByRole("button", { name: "Back to review" }).click();
        await expect(page.getByText(/Crop selected/)).toBeVisible();
        await check();
        await page.getByRole("button", { name: "Inspect at 100%" }).click();
        await page.getByRole("button", { name: "Adjust framing" }).click();
        await page.getByRole("button", { name: "Zoom in" }).click();
        await expect(page.getByRole("button", { name: "Use anyway" })).toBeVisible();
        await check();
        const tile = await page.waitForSelector("canvas");
        await page.getByRole("button", { name: "Use anyway" }).click();
        await expect(save).toBeEnabled();
        const sheet = await page.waitForSelector("canvas");
        expect(await urls.evaluate((active) => active.size)).toBe(0);
        await page.getByText("Printing tips").click();
        await check();
        const downloading = page.waitForEvent("download");
        await save.click();
        const download = await downloading;
        expect(await download.failure()).toBeNull();
        expect(await urls.evaluate((active) => active.size)).toBe(1);
        await check();
        return { ...session, sheet, tile, urls, offline, host, requests };
      }),
    );
    await setTimeout(61_000);
    for (const {
      page,
      check,
      simulatePagehide,
      close,
      sheet,
      tile,
      urls,
      offline,
      host,
      requests,
    } of sessions) {
      expect(await page.evaluate(() => window.workerAudit)).toMatchObject({
        ready: true,
        replies: 2,
        stopped: false,
      });
      await check();
      if (offline) await simulatePagehide();
      else await reset(page);
      await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
      expect(await urls.evaluate((active) => active.size)).toBe(0);
      expect(await sheet.evaluate((canvas) => [canvas.width, canvas.height])).toEqual([0, 0]);
      expect(await tile.evaluate((canvas) => [canvas.width, canvas.height])).toEqual([0, 0]);
      await check();
      await select(page);
      await check();
      const chart = await selectedChart(page);
      await simulatePagehide();
      expect(await page.evaluate(() => window.workerAudit.stopped)).toBe(true);
      await expect.poll(() => page.workers().length).toBe(0);
      expect(await chart.evaluate((canvas) => [canvas.width, canvas.height])).toEqual([0, 0]);
      await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
      await select(page);
      await close();
      expect(host.control.requests).toBe(requests);
    }
  } finally {
    await Promise.all(cases.flatMap(({ context, host }) => [context.close(), host.stop()]));
  }
});
