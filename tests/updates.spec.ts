import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";
import { marker, png } from "./charts";
import { observePrivacy } from "./observePrivacy";
import { connectionAttempts, serveBuild } from "./offlineServer";
import { alignSquareChart } from "./printTest";
import { inspect } from "./privacy";
import { readPrintPng } from "./readPrintPng";
import { current, release } from "./staticFiles";

let next: typeof current;
test.beforeAll(async ({ browserName }, info) => {
  const dir = info.outputPath(`release-b-${browserName}`);
  await build({
    logLevel: "silent",
    build: { outDir: dir },
    plugins: [
      {
        name: "release-b",
        enforce: "pre",
        transform(code, id) {
          if (id.endsWith("/src/main.tsx")) return `document.title = "Release B";\n${code}`;
        },
      },
    ],
  });
  next = release(dir);
  expect(next.script).not.toBe(current.script);
});

async function open(page: Page, url: string, build = current) {
  await page.goto(url);
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
  await expect(page.locator("script[type=module]")).toHaveJSProperty("src", url + build.script);
  await expect(page).toHaveTitle(build === current ? /PicProper/ : "Release B");
  await expect(page.locator("dialog [aria-live]")).toContainText("Ready to reopen offline");
}

function waiting(page: Page) {
  return page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state);
}

async function installed(page: Page) {
  expect(await waiting(page)).toBe("installed");
}

async function removeScript(page: Page, build = current) {
  const removed = await page.evaluate(async ({ version, script }) => {
    const cache = await window.inspectCache(`picproper:${location.pathname}:${version}`);
    return cache.delete(script);
  }, build);
  expect(removed).toBe(true);
}

for (const late of [false, true]) {
  test(`discovery after update() resolves ${late ? "cannot start a private transfer" : "still stages at startup"}`, async ({
    page,
    context,
  }) => {
    const host = await serveBuild("/picproper/", context);
    await context.addInitScript(observePrivacy, "");
    await context.addInitScript(() => {
      if (location.protocol === "about:") return;
      new BroadcastChannel("discovery").onmessage = ({ data }) => {
        document.documentElement.dataset.discovery =
          data >= window.workerAudit.readyAt ? "private" : "startup";
      };
    });
    const attempts = connectionAttempts(context);
    try {
      // Hold back the real installer and its event in A, then publish both
      // after resolving the check, as observed in WebKit. B is unmodified.
      host.control.worker += `
        const reg = self.registration;
        const update = reg.update.bind(reg);
        const get = Object.getOwnPropertyDescriptor(ServiceWorkerRegistration.prototype, "installing").get;
        let visible = false;
        Object.defineProperty(reg, "installing", {get() { return visible ? get.call(reg) : null; }});
        const found = new Promise(resolve => reg.addEventListener("updatefound", event => {
          if (visible || !reg.active) return;
          event.stopImmediatePropagation();
          resolve();
        }));
        reg.update = async () => {
          if (!get.call(reg)) {
            update().catch(() => {});
            await found;
          }
          const publish = () => {
            visible = true;
            reg.dispatchEvent(new Event("updatefound"));
            new BroadcastChannel("discovery").postMessage(Date.now());
          };
          if (${late}) self.addEventListener("message", event => {
            if (event.data === "publish") publish();
          });
          else setTimeout(publish, 50);
        };
      `;
      await open(page, host.url);
      host.publish(next);
      const traffic = () => host.control.requests - host.control.scriptChecks;
      const before = traffic();
      await open(page, host.url);
      if (!late) await installed(page);
      const during = traffic();
      await page.locator("input[type=file]").setInputFiles(png());
      await expect(page.getByRole("button", { name: "Place left eye" })).toBeFocused();
      if (late)
        await page.evaluate(() => navigator.serviceWorker.controller?.postMessage("publish"));
      await expect(page.locator("html")).toHaveAttribute(
        "data-discovery",
        late ? "private" : "startup",
      );
      expect(traffic()).toBe(during);
      if (late) expect(during).toBe(before);
      expect(await inspect(page, host.url, late ? [current] : [current, next])).toEqual([]);
      expect(attempts).toEqual([]);
    } finally {
      await host.stop();
    }
  });
}

test("a complete update waits for all tabs and rollback uses the same path", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/picproper/", context);
  await context.addInitScript(observePrivacy, "");
  const violations: string[] = [];
  context.on("console", (message) => {
    if (["Blocked by CSP", "Connection attempt", "Storage operation"].includes(message.text()))
      violations.push(message.text());
  });
  try {
    await open(page, host.url);
    expect(await inspect(page, host.url)).toEqual([]);
    // Browsers can check sw.js independently. observePrivacy also intercepts
    // explicit update() calls, even if they use that same script request.
    const traffic = () => host.control.requests - host.control.scriptChecks;
    const beforeUpdate = traffic();
    await page.locator("input[type=file]").setInputFiles(png());
    host.publish(next);
    const concurrent = await context.newPage();
    await open(concurrent, host.url);
    await expect(page.getByRole("button", { name: "Place left eye" })).toBeVisible();
    expect(await inspect(concurrent, host.url)).toEqual([]);
    expect(traffic()).toBe(beforeUpdate);
    expect(violations).toEqual([]);
    await concurrent.close();
    await page.close();

    const first = await context.newPage();
    await open(first, host.url);
    await installed(first);
    expect(await inspect(first, host.url, [current, next])).toEqual([]);

    const requests = traffic();
    await first.locator("input[type=file]").setInputFiles(png(1, 600, 600));
    await alignSquareChart(first);
    const second = await context.newPage();
    await open(second, host.url);
    await second.locator("input[type=file]").setInputFiles(png(2, 600, 600));
    await expect(first.getByRole("button", { name: "Use this photo" })).toBeVisible();
    expect(await inspect(first, host.url, [current, next])).toEqual([]);
    await first.close();
    await alignSquareChart(second);
    await second.getByRole("button", { name: "Use this photo" }).click();
    await second.getByRole("radio", { name: "Individual" }).check();
    const downloading = second.waitForEvent("download");
    await second.getByRole("button", { name: "Save PNG" }).click();
    const bytes = await readFile(await (await downloading).path());
    expect(bytes.includes(marker)).toBe(false);
    expect(readPrintPng(bytes, 600, 600).readUIntBE(0, 3)).toBe(0x00ff00);
    expect(await waiting(second)).toBe("installed");
    expect(await inspect(second, host.url, [current, next])).toEqual([]);
    expect(traffic()).toBe(requests);
    expect(violations).toEqual([]);

    const sibling = `picproper:/:${current.version}`;
    await second.evaluate(async (key) => {
      await window.inspectCache(key);
    }, sibling);
    await host.stop();
    await expect(fetch(host.url)).rejects.toThrow();
    await second.close();
    const offline = await context.newPage();
    await open(offline, host.url, next);
    expect(await offline.evaluate((key) => caches.delete(key), sibling)).toBe(true);
    expect(await inspect(offline, host.url, [next])).toEqual([]);
    await offline.close();

    host.publish(current);
    await host.start();
    const rollback = await context.newPage();
    await open(rollback, host.url, next);
    await installed(rollback);
    expect(await inspect(rollback, host.url, [next, current])).toEqual([]);
    await rollback.close();
    await host.stop();
    const restored = await context.newPage();
    await open(restored, host.url);
    expect(await inspect(restored, host.url)).toEqual([]);
  } finally {
    await host.stop();
  }
});

test("navigation checks do not mask explicit worker updates during an edit", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/picproper/", context);
  await context.addInitScript(observePrivacy, "");
  const attempts = connectionAttempts(context);
  host.control.cacheControl = "max-age=600";
  host.control.worker += `
    self.addEventListener("message", (event) => {
      if (event.data === "probe-update") event.waitUntil(self.registration.update());
    });
  `;
  try {
    await open(page, host.url);
    const before = host.control.requests;
    await open(page, host.url);
    // Unlike the byte-exact host check, select immediately, even if the
    // browser hasn't sent its automatic navigation check yet.
    await page.locator("input[type=file]").setInputFiles(png());
    await expect(page.getByRole("button", { name: "Place left eye" })).toBeFocused();
    await expect
      .poll(() => host.control.traffic.slice(before))
      .toEqual(["worker check", "worker check"]);
    expect(attempts).toEqual([]);

    await page.evaluate(() => navigator.serviceWorker.controller?.postMessage("probe-update"));
    await expect.poll(() => attempts.length).toBeGreaterThan(0);
    await expect.poll(() => host.control.traffic.slice(before + 2)).toEqual(["worker check"]);
  } finally {
    await host.stop();
  }
});

test("a stale worker response delays rollback on a cacheable static host", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/");
  host.control.cacheControl = "max-age=600";
  try {
    await open(page, host.url);
    host.publish(next);
    await open(page, host.url);
    await installed(page);
    await page.close();

    // Restore A, but simulate an edge still returning B for the worker check.
    const stale = host.control.worker;
    host.publish(current);
    host.control.worker = stale;
    const checks = host.control.scriptChecks;
    const pending = await context.newPage();
    await open(pending, host.url, next);
    expect(host.control.scriptChecks).toBeGreaterThan(checks);
    expect(await waiting(pending)).toBeUndefined();
    expect(await pending.evaluate(() => caches.keys())).toEqual([`picproper:/:${next.version}`]);

    host.publish(current);
    await open(pending, host.url, next);
    await installed(pending);
    await pending.close();
    await host.stop();
    const restored = await context.newPage();
    await open(restored, host.url);
    expect(await restored.evaluate(() => caches.keys())).toEqual([
      `picproper:/:${current.version}`,
    ]);
  } finally {
    await host.stop();
  }
});

for (const fault of ["corrupt", "interrupted", "incompatible model", "partial write"]) {
  test(`update failure (${fault}) leaves the prior release usable offline`, async ({
    page,
    context,
  }) => {
    const host = await serveBuild("/");
    await context.addInitScript(observePrivacy, "");
    try {
      if (fault === "interrupted") {
        // Reproduce WebKit exposing an installing worker as "parsed" before
        // the first statechange. The interrupted body must still be aborted.
        host.control.worker += `
          const state = Object.getOwnPropertyDescriptor(ServiceWorker.prototype, "state").get;
          Object.defineProperty(ServiceWorker.prototype, "state", {
            get() {
              const value = state.call(this);
              return value === "installing" ? "parsed" : value;
            }
          });
        `;
      }
      await open(page, host.url);
      host.publish(next);
      const { control } = host;
      const checks = control.scriptChecks;
      if (fault === "corrupt") control.corrupt = next.script;
      if (fault === "interrupted") {
        control.stall = next.script;
        control.stallStatus = 200;
      }
      if (fault === "incompatible model") {
        const manifest = {
          profile: { id: "us/passport/print", revision: 1 },
          model: "not-supported",
          assets: next.expectedCache,
        };
        const version = createHash("sha256").update(JSON.stringify(manifest)).digest("base64");
        control.worker = control.worker
          .replace('"model":null', '"model":"not-supported"')
          .replace(next.version, version);
      }
      if (fault === "partial write") {
        control.worker += `
          const put = Cache.prototype.put;
          Cache.prototype.put = function(key, value) {
            if (key.endsWith("512.png")) return Promise.reject(new Error("Quota exceeded"));
            return put.call(this, key, value);
          };
        `;
      }
      await open(page, host.url);
      expect(control.scriptChecks).toBeGreaterThan(checks);
      if (fault === "corrupt") expect(control.corruptions).toBeGreaterThan(0);
      if (fault === "interrupted") expect(control.stalled).toBeGreaterThan(0);
      expect(control.pending).toBe(0);
      expect(await waiting(page)).toBeUndefined();
      expect(await inspect(page, host.url)).toEqual([]);
      await page.close();
      await host.stop();
      await expect(fetch(host.url)).rejects.toThrow();
      const offline = await context.newPage();
      await open(offline, host.url);
      expect(await inspect(offline, host.url)).toEqual([]);
    } finally {
      await host.stop();
    }
  });
}

for (const base of ["/", "/picproper/"]) {
  test(`damage to a waiting update at ${base} preserves the prior release across activation`, async ({
    page,
    context,
  }) => {
    const host = await serveBuild(base);
    await context.addInitScript(observePrivacy, "");
    try {
      await open(page, host.url);
      host.publish(next);
      await open(page, host.url);
      await installed(page);
      expect(await inspect(page, host.url, [current, next])).toEqual([]);
      await page.evaluate(async ({ version, script }) => {
        const cache = await window.inspectCache(`picproper:${location.pathname}:${version}`);
        if (location.pathname === "/") await cache.put(script, new Response("damaged"));
        else if (!(await cache.delete(script))) throw new Error("Missing waiting script");
      }, next);
      await page.getByRole("button", { name: /Privacy/ }).click();
      await expect(page.getByRole("dialog")).toContainText("Ready to reopen offline");
      await host.stop();
      await expect(fetch(host.url)).rejects.toThrow();
      await page.close();
      const offline = await context.newPage();
      await open(offline, host.url);
      expect(await inspect(offline, host.url)).toEqual([]);
      await offline.close();

      await host.start();
      const repairing = await context.newPage();
      await open(repairing, host.url);
      expect(await inspect(repairing, host.url, [current, next])).toEqual([]);
      await repairing.close();
      await host.stop();
      const restored = await context.newPage();
      await open(restored, host.url, next);
      expect(await inspect(restored, host.url, [next])).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  test(`eviction at ${base} cannot trigger another tab's online fallback during editing`, async ({
    page,
    context,
  }) => {
    const host = await serveBuild(base, context);
    await context.addInitScript(observePrivacy, "");
    const attempts = connectionAttempts(context);
    try {
      await open(page, host.url);
      host.publish(next);
      await open(page, host.url);
      await installed(page);
      const traffic = () => host.control.requests - host.control.scriptChecks;
      const requests = traffic();
      await page.locator("input[type=file]").setInputFiles(png());
      await page.getByRole("button", { name: "Place left eye" }).press("Enter");
      await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
      await removeScript(page);
      const other = await context.newPage();
      await other.goto(host.url);
      await expect(other.getByText(/close other PicProper tabs/)).toBeVisible();
      await expect(other.locator("script")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
      expect(await waiting(page)).toBe("installed");
      expect(traffic()).toBe(requests);
      expect(attempts).toEqual([]);
      await host.stop();
      await other.close();
      await page.close();
      const offline = await context.newPage();
      await open(offline, host.url, next);
      expect(await inspect(offline, host.url, [next])).toEqual([]);
    } finally {
      await host.stop();
    }
  });
}

test("an evicted editor can recover when the host no longer serves its build", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/");
  await context.addInitScript(observePrivacy, "");
  try {
    await open(page, host.url);
    await removeScript(page);
    host.publish(next);
    await page.reload();
    await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
    await expect(page).toHaveTitle("Release B");
    await expect(page.locator("dialog [aria-live]")).toContainText("Offline reopening unavailable");
    await installed(page);
    await page.close();
    await host.stop();
    const offline = await context.newPage();
    await open(offline, host.url, next);
    expect(await inspect(offline, host.url, [next])).toEqual([]);
  } finally {
    await host.stop();
  }
});

test("a damaged fallback can recover online in the same window after a private edit", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/", context);
  await context.addInitScript(observePrivacy, "");
  const attempts = connectionAttempts(context);
  try {
    await open(page, host.url);
    host.publish(next);
    await open(page, host.url);
    await installed(page);
    await removeScript(page, next);
    await host.stop();
    await page.close();
    const fallback = await context.newPage();
    await open(fallback, host.url);
    expect(await inspect(fallback, host.url)).toEqual([]);
    await fallback.locator("input[type=file]").setInputFiles(png());
    await fallback.getByRole("button", { name: "Place left eye" }).press("Enter");
    await removeScript(fallback, current);
    await host.start();
    const traffic = () => host.control.requests - host.control.scriptChecks;
    const before = traffic();
    const other = await context.newPage();
    await other.goto(host.url);
    await expect(other.getByText(/close other PicProper tabs/)).toBeVisible();
    await expect(fallback.getByRole("button", { name: "Undo" })).toBeEnabled();
    expect(traffic()).toBe(before);
    expect(attempts).toEqual([]);
    await other.close();

    await fallback.reload();
    await expect(fallback.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
    await expect(fallback).toHaveTitle("Release B");
    await expect(fallback.locator("dialog [aria-live]")).toContainText("Ready to reopen offline");
    expect(await inspect(fallback, host.url, [next])).toEqual([]);
    await host.stop();
    await open(fallback, host.url, next);
  } finally {
    await host.stop();
  }
});
