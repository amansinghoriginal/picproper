import { setTimeout } from "node:timers/promises";
import { expect, type Page, test } from "@playwright/test";
import { marker, png } from "./charts";
import { openPrivate, root, subpath } from "./privacy";

test.use({ trace: "off", video: "off", screenshot: "off" });

async function select(page: Page) {
  await page.locator("input[type=file]").setInputFiles(png());
  await expect(page.getByRole("button", { name: /start over/i })).toBeVisible();
}

async function reset(page: Page) {
  await page.getByRole("button", { name: /start over/i }).click();
  await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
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
  const { page, close } = await openPrivate(context, root);
  await select(page);
  await reset(page);
  await page.evaluate(() => {
    window.addEventListener("pagehide", () => navigator.sendBeacon("./privacy-control"));
  });
  await expect(close()).rejects.toThrow("policy violation");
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
  test.setTimeout(110_000);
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
        return session;
      }),
    );
    await setTimeout(61_000);
    for (const { page, check, close } of sessions) {
      await check();
      await reset(page);
      await check();
      await select(page);
      await check();
      await close();
    }
  } finally {
    await Promise.all(cases.map(({ context }) => context.close()));
  }
});
