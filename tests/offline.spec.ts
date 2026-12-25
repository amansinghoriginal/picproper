import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { marker, png } from "./charts";
import { observePrivacy } from "./observePrivacy";
import { connectionAttempts, serveBuild } from "./offlineServer";
import { alignSquareChart } from "./printTest";
import { openPrivate, root, watchDownloadUrls } from "./privacy";
import { readPrintPng } from "./readPrintPng";
import { mark, script, staticFiles, style } from "./staticFiles";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const picker = (page: Page) => page.locator("input[type=file]");

async function status(page: Page, available: boolean) {
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await button(page, /Privacy/).click();
  const dialog = page.getByRole("dialog", { name: "Privacy" });
  await expect(dialog).toContainText(
    available ? "Ready to reopen offline" : "Offline reopening unavailable",
  );
  await expect(dialog).toContainText("Installation is optional");
  await button(page, "Close").click();
}

async function verifyBatch(page: Page) {
  await picker(page).setInputFiles([png(1, 600, 600), png(2, 600, 600)]);
  await button(page, "Continue with photo 1").click();
  for (let i = 0; i < 2; i++) {
    await alignSquareChart(page);
    await button(page, "Use this photo").click();
  }
  await button(page, "Preview 2 selected photos").click();
  await page.getByRole("radio", { name: "Individual" }).check();
  for (const [number, colors] of [
    [1, [0xff0000, 0x00ff00, 0x0000ff, 0xffff00]],
    [2, [0x00ff00, 0xff0000, 0xffff00, 0x0000ff]],
  ] as const) {
    if (number === 2) await button(page, "Next photo").click();
    const downloading = page.waitForEvent("download");
    await button(page, "Save PNG").click();
    const file = await downloading;
    expect(file.suggestedFilename()).toBe(`picproper-2x2-${number}.png`);
    const bytes = await readFile(await file.path());
    expect(bytes.includes(marker)).toBe(false);
    const pixels = readPrintPng(bytes, 600, 600);
    for (let y = 0; y < 600; y++) {
      for (let x = 0; x < 600; x++) {
        const expected = colors[(y < 300 ? 0 : 2) + (x < 300 ? 0 : 1)];
        if (pixels.readUIntBE(3 * (y * 600 + x), 3) !== expected)
          throw new Error(`Unexpected pixels for photo ${number}`);
      }
    }
  }
}

for (const base of ["/", "/picproper/"]) {
  test(`decline installation, stop the server, reopen ${base} in a new tab and save a batch`, async ({
    context,
    browserName,
  }) => {
    const host = await serveBuild(base);
    try {
      const first = await context.newPage();
      await first.goto(host.url);
      await status(first, true);
      expect(await first.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(
        host.url,
      );
      await expect(first.locator("link[rel=manifest]")).toHaveJSProperty(
        "href",
        `${host.url}manifest.webmanifest`,
      );
      if (browserName === "chromium") {
        const cdp = await context.newCDPSession(first);
        const manifest = await cdp.send("Page.getAppManifest");
        expect(manifest.errors).toEqual([]);
        expect(JSON.parse(manifest.data ?? "{}").display).toBe("standalone");
        expect(manifest.manifest).toMatchObject({
          id: host.url,
          scope: host.url,
          startUrl: host.url,
        });
        expect((await cdp.send("Page.getInstallabilityErrors")).installabilityErrors).toEqual([]);
      }
      // Native install UI isn't automated. Simulate a dismissal and detect any forced prompt.
      expect(
        await first.evaluate(() => {
          let prompts = 0;
          window.dispatchEvent(
            Object.assign(new Event("beforeinstallprompt"), {
              prompt: () => prompts++,
              userChoice: Promise.resolve({ outcome: "dismissed" }),
            }),
          );
          return prompts;
        }),
      ).toBe(0);
      await first.getByRole("radio", { name: "Baby" }).check();
      await button(first, "Try 3 samples").click();
      await expect(first.getByRole("listitem")).toHaveCount(3);
      await first.close();
      await host.stop();
      await expect(fetch(host.url)).rejects.toThrow();
      const { page, check, close } = await openPrivate(context, host.url);
      await status(page, true);
      const urls = await watchDownloadUrls(page);
      await verifyBatch(page);
      await check();
      expect(await urls.evaluate((active) => active.size)).toBe(1);
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
      expect(await urls.evaluate((active) => active.size)).toBe(0);
      await expect(page.locator("canvas")).toHaveCount(0);
      await expect(picker(page)).toHaveValue("");
      await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
      await close();
    } finally {
      await host.stop();
    }
  });

  for (const [asset, code] of [
    [mark, base === "/" ? 0 : 200],
    [mark, 503],
    [style, 503],
  ] as const) {
    const kind = asset === mark ? "logo" : "stylesheet";
    test(`evicted ${kind} stalls at ${base} (${code || "no headers"}) without leaving requests open`, async ({
      context,
      browserName,
    }) => {
      const host = await serveBuild(base, context);
      await context.addInitScript(observePrivacy, "");
      const attempts = connectionAttempts(context);
      try {
        const first = await context.newPage();
        await first.goto(host.url);
        await status(first, true);
        await evict(first, asset);
        await first.close();
        host.control.stall = asset;
        host.control.stallStatus = code;
        const page = await context.newPage();
        await page.goto(host.url, { waitUntil: "domcontentloaded" });
        await expect(picker(page)).toBeEnabled({ timeout: 7000 });
        expect(host.control.pending).toBe(0);
        expect(host.control.stalled).toBeGreaterThan(0);
        await expect(button(page, "Try 3 samples")).toBeEnabled();
        const requests = host.control.requests;
        const checks = host.control.scriptChecks;
        await picker(page).setInputFiles(png());
        await expect(button(page, "Place left eye")).toBeFocused();
        expect(host.control.pending).toBe(0);
        await button(page, /start over/i).click();
        await status(page, false);
        // WebKit can check the worker script independently after navigation.
        // Explicit register(), update() and fetch calls must still fail here.
        const browserChecks = browserName === "webkit" ? host.control.scriptChecks - checks : 0;
        expect(host.control.requests).toBe(requests + browserChecks);
        expect(attempts).toEqual([]);
        host.control.stall = "";
        await page.reload();
        await status(page, true);
      } finally {
        await host.stop();
      }
    });
  }

  test(`evicted editor script at ${base} shows recovery if HTML loads but JS returns 503`, async ({
    context,
  }) => {
    const host = await serveBuild(base);
    try {
      const first = await context.newPage();
      await first.goto(host.url);
      await status(first, true);
      await evict(first, script);
      await first.close();
      host.control.unavailable = script;
      const page = await context.newPage();
      expect((await page.goto(host.url))?.status()).toBe(200);
      expect(host.control.failures).toBeGreaterThan(0);
      const message = page.getByText(/reconnect and reload/i);
      await expect(message).toBeVisible();
      await expect(picker(page)).toHaveCount(0);
      host.control.unavailable = "";
      await page.reload();
      await status(page, true);
      await expect(message).toHaveCount(0);
    } finally {
      await host.stop();
    }
  });
}

async function evict(page: Page, path: string) {
  const removed = await page.evaluate(async (path) => {
    const cache = await caches.open((await caches.keys())[0] ?? "");
    return cache.delete(path);
  }, path);
  expect(removed).toBe(true);
}

test("browser script checks cannot hide an explicit update during editing", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/", context);
  await context.addInitScript(observePrivacy, "");
  const attempts = connectionAttempts(context);
  try {
    await page.goto(host.url);
    await status(page, true);
    await picker(page).setInputFiles(png());
    await expect(button(page, "Place left eye")).toBeFocused();
    expect(attempts).toEqual([]);
    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update().catch(() => {});
    });
    expect(attempts).toEqual(["Connection attempt"]);
  } finally {
    await host.stop();
  }
});

test("disabled site storage keeps manual editing and verification available", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "caches", {
      get() {
        throw new DOMException("Storage denied", "SecurityError");
      },
    });
  });
  await page.goto(root);
  await status(page, false);
  await verifyBatch(page);
});

test("a stalled static download gates both entry points, then gives way to manual mode", async ({
  page,
}) => {
  const host = await serveBuild("/");
  try {
    host.control.worker = `
      const original = self.fetch.bind(self);
      self.fetch = (url, options) => {
        if (!url.endsWith("picproper-512.png")) return original(url, options);
        return new Promise((_, reject) => options.signal.addEventListener("abort", reject));
      };
      ${host.control.worker}`;
    await page.goto(host.url);
    await expect(picker(page)).toBeDisabled();
    await expect(button(page, "Try 3 samples")).toBeDisabled();
    await status(page, false);
    const requests = host.control.requests;
    await picker(page).setInputFiles(png());
    await expect(button(page, "Place left eye")).toBeFocused();
    expect(host.control.requests).toBe(requests);
  } finally {
    await host.stop();
  }
});

test("partial setup, corruption and eviction stay recoverable without background repair", async ({
  page,
}) => {
  const host = await serveBuild("/picproper/");
  try {
    host.control.corrupt = "picproper-512.png";
    await page.goto(host.url);
    await status(page, false);
    await picker(page).setInputFiles(png());
    await expect(button(page, "Place left eye")).toBeFocused();
    await button(page, /start over/i).click();
    host.control.corrupt = "";
    await page.reload();
    await status(page, true);
    await page.evaluate(async () => {
      const cache = await caches.open((await caches.keys())[0] ?? "");
      await cache.delete("picproper-192.png");
    });
    await host.stop();
    await page.reload();
    await status(page, false);
    await picker(page).setInputFiles(png());
    await expect(button(page, "Place left eye")).toBeFocused();
    await host.start();
    await page.reload();
    await status(page, true);
    // A browser can finish its own sw.js update check after reload. Privacy
    // must not request any repair files or initiate a worker update itself.
    const repairRequests = () => host.control.requests - host.control.scriptChecks;
    const requests = repairRequests();
    const updates = await page.evaluateHandle(() => {
      const calls = { count: 0 };
      const record = () => {
        calls.count++;
        throw new Error("Unexpected worker update");
      };
      navigator.serviceWorker.register = record;
      ServiceWorkerRegistration.prototype.update = record;
      return calls;
    });
    await page.evaluate(async (script) => {
      const cache = await caches.open((await caches.keys())[0] ?? "");
      await cache.put(script, new Response("wrong bytes"));
    }, script);
    await status(page, false);
    expect(repairRequests()).toBe(requests);
    expect(await updates.jsonValue()).toEqual({ count: 0 });
    await host.stop();
    await page.reload();
    await expect(page.getByRole("heading")).toHaveText("PicProper isn’t available offline");
    await expect(page.getByText(/Reconnect and reload/)).toBeVisible();
    await host.start();
    await page.reload();
    await status(page, true);
    await page.evaluate(async () => {
      for (const name of await caches.keys()) await caches.delete(name);
    });
    await status(page, false);
    await page.reload();
    await status(page, true);
    await page.goto(`${host.url}picproper-512.png?other=1`);
    await page.goto(`${host.url}not-an-asset`);
    const keys = await page.evaluate(async () => {
      const cache = await caches.open((await caches.keys())[0] ?? "");
      return (await cache.keys()).map((request) => request.url);
    });
    expect(keys.sort()).toEqual(
      [...staticFiles.keys(), "active-build.json"].map((path) => host.url + path).sort(),
    );
  } finally {
    await host.stop();
  }
});

test("returning from history clears the demo and starts a fresh personal session", async ({
  page,
}) => {
  await page.goto(root);
  await button(page, "Try 3 samples").click();
  await button(page, "Continue with photo 1").click();
  await button(page, "Place left eye").press("Enter");
  await expect(button(page, "Undo")).toBeEnabled();
  await page.goto("about:blank");
  await page.goBack();
  await status(page, true);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(button(page, "Exit demo")).toHaveCount(0);
  await picker(page).setInputFiles(png());
  await expect(button(page, "Place left eye")).toBeFocused();
  await expect(button(page, "Undo")).toBeDisabled();
});
