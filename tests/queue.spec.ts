import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { type Download, expect, type Page, test } from "@playwright/test";
import { enlargeText, tabTo } from "./accessibility";
import { marker, png } from "./charts";
import { alignSquareChart, stallDecode } from "./printTest";
import { openPrivate, root, subpath, watchDownloadUrls } from "./privacy";
import { readPrintPng } from "./readPrintPng";

test.use({ hasTouch: true });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const save = (page: Page) => button(page, "Save PNG");
const copies = (page: Page, number: number) =>
  page.getByRole("combobox", { name: `Copies of Photo ${number}` });

async function select(page: Page, count: 2 | 3) {
  // Approve out of order; skip the second file. Orientations give each crop distinct pixels.
  await page
    .locator("input[type=file]")
    .setInputFiles([1, 4, 2, 3].slice(0, count + 1).map((turn) => png(turn, 600, 600)));
  await page.getByRole("button", { name: new RegExp(`Open photo ${count + 1}`, "i") }).click();
  for (const position of count === 3 ? [4, 1, 2, 3] : [3, 1, 2]) {
    if (position === 2) await button(page, "Skip photo").click();
    else {
      await alignSquareChart(page);
      await button(page, "Use this photo").click();
    }
  }
  await button(page, `Preview ${count} selected photos`).click();
  await expect(save(page)).toBeEnabled();
}

const red = "ff0000",
  green = "00ff00",
  blue = "0000ff",
  yellow = "ffff00";
const A = [red, green, blue, yellow];
const B = [green, red, yellow, blue];
const C = [yellow, blue, green, red];

function checkPhoto(rgb: Buffer, quadrants: string[], x = 0) {
  const width = x ? 1800 : 600;
  const parts = quadrants.map((hex) => Buffer.alloc(900, Buffer.from(hex, "hex")));
  const top = Buffer.concat(parts.slice(0, 2));
  const bottom = Buffer.concat(parts.slice(2));
  for (let y = 0; y < 600; y++) {
    const start = ((y + (x ? 300 : 0)) * width + x) * 3;
    if (!rgb.subarray(start, start + 1800).equals(y < 300 ? top : bottom)) {
      throw new Error(`Wrong pixels at row ${y} of tile starting at ${x}`);
    }
  }
}

async function read(download: Download, name: string, sheet = false) {
  expect(download.suggestedFilename()).toBe(`picproper-${name}.png`);
  const bytes = await readFile(await download.path());
  expect(bytes.includes(marker)).toBe(false);
  return readPrintPng(bytes, sheet ? 1800 : 600, sheet ? 1200 : 600);
}

async function sheet(page: Page, name: string, left: string[], right: string[]) {
  await expect(save(page)).toBeEnabled();
  const download = page.waitForEvent("download");
  await save(page).press("Enter");
  const rgb = await read(await download, name, true);
  checkPhoto(rgb, left, 150);
  checkPhoto(rgb, right, 1050);
  const start = 3 * (1050 * 1800 + 750);
  expect(rgb.subarray(start, start + 900).equals(Buffer.alloc(900))).toBe(true);
}

test("mixed sheets keep import order, repeat only the empty slot and apply counts first", async ({
  context,
  browserName,
}) => {
  const { page, check, close } = await openPrivate(context, subpath, true);
  const urls = await watchDownloadUrls(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await select(page, 3);
  await expect(page.getByText("Sheet 1 of 2")).toBeVisible();
  await expect(button(page, "Previous sheet")).toBeDisabled();
  await sheet(page, "4x6-1", A, B);
  await check();
  if (browserName === "chromium") {
    const cdp = await context.newCDPSession(page);
    const box = await page.getByRole("img", { name: /Print sheet/ }).boundingBox();
    if (!box) throw new Error("No sheet");
    const finger = (x: number) => [{ x: box.x + x * box.width, y: box.y + box.height / 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: finger(0.8) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: finger(0.2) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else await button(page, "Next sheet").tap();
  await expect(page.getByText(/Photo 4 twice · 1 spare/)).toBeVisible();
  await expect(button(page, "Next sheet")).toBeDisabled();
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  await sheet(page, "4x6-2", C, C);
  await button(page, "Previous sheet").press("Enter");
  await expect(page.getByText(/Photo 1 \+ Photo 3/)).toBeVisible();
  await expect(save(page)).toBeEnabled();
  await page.getByText("Print copies").tap();
  await expect(page.getByRole("combobox", { name: /Copies of Photo/ })).toHaveCount(3);
  await copies(page, 1).selectOption("2");
  await expect(page.getByText(/1 spare/)).toHaveCount(0);
  await sheet(page, "4x6-1", A, A);
  await button(page, "Next sheet").press("Enter");
  await sheet(page, "4x6-2", B, C);
  await check();
  const jobs = await page.evaluate(() => window.workerAudit.replies);
  await copies(page, 3).selectOption("99");
  await expect(page.getByText("Sheet 1 of 51")).toBeVisible();
  await expect(save(page)).toBeEnabled();
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  expect(await page.evaluate(() => window.workerAudit.replies)).toBe(jobs + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await button(page, "All photos").click();
  await expect(page.getByText(/3 selected · 1 skipped/)).toBeVisible();
  await button(page, "Preview 3 selected photos").click();
  await expect(page.getByText("Sheet 1 of 51")).toBeVisible();
  await check();
  await button(page, "Start over · Remove all photos").click();
  await close();
});

test("one or all individual files ignore print copies, with separate saves for blocked downloads", async ({
  context,
}) => {
  const { page, check, close, simulatePagehide } = await openPrivate(context, root);
  const urls = await watchDownloadUrls(page);
  await select(page, 3);
  await page.getByText("Print copies").click();
  await copies(page, 3).selectOption("3");
  await page.getByRole("radio", { name: "Individual" }).check();
  await expect(page.getByText("File 1 of 3")).toBeVisible();
  await button(page, "Next photo").press("Enter");
  await expect(page.getByRole("img", { name: /Photo 3, square crop/ })).toBeVisible();
  const single = page.waitForEvent("download");
  await save(page).click();
  checkPhoto(await read(await single, "2x2-3"), B);
  await check();
  // Simulate a browser that silently accepts only the first of three requests.
  const attempts = await page.evaluateHandle(() => {
    const click = HTMLAnchorElement.prototype.click;
    const names: string[] = [];
    HTMLAnchorElement.prototype.click = function () {
      names.push(this.download);
      if (names.length === 1) click.call(this);
      if (names.length === 3) HTMLAnchorElement.prototype.click = click;
    };
    return names;
  });
  const first = page.waitForEvent("download");
  await button(page, "Save all 3 photos").click();
  checkPhoto(await read(await first, "2x2-1"), A);
  await expect(page.getByRole("status")).toContainText(
    "3 downloads requested. Check your downloads",
  );
  expect(await attempts.jsonValue()).toEqual([1, 3, 4].map((n) => `picproper-2x2-${n}.png`));
  await page.getByText(/Save separately/).click();
  const announcements = await page.getByRole("status").evaluateHandle((region) => {
    const updates: (string | null)[] = [];
    new MutationObserver(() => updates.push(region.textContent)).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return updates;
  });
  for (const [number, photo] of [
    [3, B],
    [4, C],
    [4, C],
  ] as const) {
    const next = page.waitForEvent("download");
    await button(page, `Save photo ${number}`).press("Enter");
    checkPhoto(await read(await next, `2x2-${number}`), photo);
  }
  expect(await announcements.jsonValue()).toEqual(
    [3, 4, 4].map((number) => `Download requested for photo ${number}. Check your downloads.`),
  );
  expect(await urls.evaluate((active) => active.size)).toBe(3);
  await check();
  await simulatePagehide();
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  await close();
});

test("Save all keeps keyboard focus through failed verification and a successful retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await select(page, 3);
  await enlargeText(page);
  await page.getByRole("radio", { name: "Individual" }).check();
  const all = button(page, "Save all 3 photos");
  await expect(all).toBeEnabled();
  await tabTo(page, all);
  const received: Download[] = [];
  page.on("download", (file) => received.push(file));
  for (const fail of [true, false]) {
    const gate = await stallDecode(page, fail);
    await page.keyboard.press("Enter");
    await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(600);
    await expect(page.getByRole("status")).toHaveText("Checking all photos…");
    await expect(all).toBeDisabled();
    await expect(all).toBeFocused();
    await expect(all).toBeInViewport();
    await page.keyboard.press("Enter");
    await gate.evaluate((probe) => probe.release());
    await expect(all).toBeEnabled();
    await expect(all).toBeFocused();
    await expect(all).toBeInViewport();
    if (fail) {
      await expect(page.getByRole("alert")).toContainText("Couldn’t verify all photos");
      await expect(all).toHaveAccessibleDescription(/Try again or save each photo separately/);
      expect(received).toHaveLength(0);
    }
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("3 downloads requested");
  await expect.poll(() => received.length).toBe(3);
  const photos = new Map([
    ["2x2-1", A],
    ["2x2-3", B],
    ["2x2-4", C],
  ]);
  for (const [name, colors] of photos) {
    const file = received.find((item) => item.suggestedFilename() === `picproper-${name}.png`);
    if (!file) throw new Error(`Missing ${name}`);
    checkPhoto(await read(file, name), colors);
  }
});

test("the selected output stays marked after keyboard focus leaves the group", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  if (browserName === "chromium") {
    await page.emulateMedia({ forcedColors: "active" });
    expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
  }
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await select(page, 2);
  const sheets = page.getByRole("radio", { name: "Print sheets" });
  const single = page.getByRole("radio", { name: "Individual" });
  const tab = process.platform === "darwin" && browserName === "webkit" ? "Alt+Tab" : "Tab";
  for (const [checked, other] of [
    [sheets, single],
    [single, sheets],
  ] as const) {
    if (checked === single) await sheets.press("ArrowRight");
    await expect(checked).toBeChecked();
    await expect(save(page)).toBeEnabled();
    await checked.press(tab);
    await expect(save(page)).toBeFocused();
    await expect(page.locator("label").filter({ has: checked }).locator("svg")).toBeVisible();
    await expect(page.locator("label").filter({ has: other }).locator("svg")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
});

test("changing counts and output invalidates work even with identical approvals", async ({
  page,
}) => {
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await select(page, 2);
  await sheet(page, "4x6", A, B);
  await page.getByText("Print copies").click();
  const old = await stallDecode(page);
  await copies(page, 1).selectOption("2");
  await expect.poll(() => old.evaluate((gate) => gate.width())).toBe(1800);
  await expect(save(page)).toBeDisabled();
  await copies(page, 1).selectOption("1");
  await expect(save(page)).toBeEnabled();
  await old.evaluate((gate) => gate.release());
  await expect.poll(() => old.evaluate((gate) => gate.width())).toBe(0);
  await sheet(page, "4x6", A, B);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
  await page.getByRole("radio", { name: "Individual" }).check();
  await expect(save(page)).toBeEnabled();
  const pending = await stallDecode(page);
  const urls = await watchDownloadUrls(page);
  const downloads: string[] = [];
  page.on("download", (item) => downloads.push(item.suggestedFilename()));
  await button(page, "Save all 2 photos").click();
  await expect.poll(() => pending.evaluate((gate) => gate.width())).toBe(600);
  await page.getByRole("radio", { name: "Print sheets" }).check();
  await pending.evaluate((gate) => gate.release());
  await expect.poll(() => pending.evaluate((gate) => gate.width())).toBe(0);
  await expect(save(page)).toBeEnabled();
  await expect(page.getByRole("img", { name: /Photo 1 \+ Photo 3/ })).toBeVisible();
  expect(downloads).toEqual([]);
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  await page.getByRole("radio", { name: "Individual" }).check();
  const received: Download[] = [];
  page.on("download", (item) => received.push(item));
  await button(page, "Save all 2 photos").click();
  await expect.poll(() => received.length).toBe(2);
  for (const item of received) {
    const first = item.suggestedFilename() === "picproper-2x2-1.png";
    checkPhoto(await read(item, first ? "2x2-1" : "2x2-3"), first ? A : B);
  }
  expect(downloads.sort()).toEqual(["picproper-2x2-1.png", "picproper-2x2-3.png"]);
});
