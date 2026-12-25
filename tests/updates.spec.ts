import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";
import { marker, png } from "./charts";
import { observePrivacy } from "./observePrivacy";
import { serveBuild } from "./offlineServer";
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
    expect(await waiting(first)).toBe("installed");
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
    expect(await waiting(rollback)).toBe("installed");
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

for (const fault of ["corrupt", "interrupted", "incompatible model", "partial write"]) {
  test(`update failure (${fault}) leaves the prior release usable offline`, async ({
    page,
    context,
  }) => {
    const host = await serveBuild("/");
    await context.addInitScript(observePrivacy, "");
    try {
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

test("an evicted editor can recover when the host no longer serves its build", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/");
  await context.addInitScript(observePrivacy, "");
  try {
    await open(page, host.url);
    const removed = await page.evaluate(async ({ version, script }) => {
      const cache = await window.inspectCache(`picproper:/:${version}`);
      return cache.delete(script);
    }, current);
    expect(removed).toBe(true);
    host.publish(next);
    await page.reload();
    await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
    await expect(page).toHaveTitle("Release B");
    await expect(page.locator("dialog [aria-live]")).toContainText("Offline reopening unavailable");
    expect(await waiting(page)).toBe("installed");
    await page.close();
    await host.stop();
    const offline = await context.newPage();
    await open(offline, host.url, next);
    expect(await inspect(offline, host.url, [next])).toEqual([]);
  } finally {
    await host.stop();
  }
});
