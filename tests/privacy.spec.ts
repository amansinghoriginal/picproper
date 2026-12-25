import { setTimeout } from "node:timers/promises";
import { expect, type Page, test } from "@playwright/test";
import { marker, png } from "./charts";
import { openPrivate, root, subpath } from "./privacy";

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

test("connected and disconnected production sessions stay private through exit", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  // Isolate each mount and network mode but overlap the four real-time idle windows.
  const cases = await Promise.all(
    [root, subpath].flatMap((url) =>
      [false, true].map(async (offline) => ({ url, offline, context: await browser.newContext() })),
    ),
  );
  try {
    const sessions = await Promise.all(
      cases.map(async ({ url, offline, context }) => {
        const session = await openPrivate(context, url, offline);
        const { page, check } = session;
        const urls = await page.evaluateHandle(() => {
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
        return { ...session, sheet, tile, urls, offline };
      }),
    );
    await setTimeout(61_000);
    for (const { page, check, simulatePagehide, close, sheet, tile, urls, offline } of sessions) {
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
      expect(await chart.evaluate((canvas) => [canvas.width, canvas.height])).toEqual([0, 0]);
      await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
      await select(page);
      await close();
    }
  } finally {
    await Promise.all(cases.map(({ context }) => context.close()));
  }
});
