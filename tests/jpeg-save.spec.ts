import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { type Download, expect, type Page, test } from "@playwright/test";
import { marker, taggedPng } from "./charts";
import { alignSquareChart, stallDecode, tracePreview } from "./printTest";
import { openPrivate, root, subpath, watchDownloadUrls } from "./privacy";
import { readPrintJpeg } from "./readPrintJpeg";
import { readPrintPng } from "./readPrintPng";
import { checkMargins } from "./sheet";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const format = (page: Page) => page.getByRole("combobox", { name: "File format" });

function chart(detail: boolean) {
  const rgb = Buffer.alloc(600 * 600 * 3);
  const rows = Buffer.alloc(600 * 1801);
  for (let y = 0; y < 600; y++) {
    for (let x = 0; x < 600; x++) {
      const color = detail
        ? (x + y) % 2 === 0
          ? 0xff0000
          : 0x00ffff
        : x < 300
          ? 0x070d13
          : 0xf6f0eb;
      rgb.writeUIntBE(color, (600 * y + x) * 3, 3);
    }
    rgb.copy(rows, y * 1801 + 1, y * 1800, (y + 1) * 1800);
  }
  return { input: taggedPng(600, 600, deflateSync(rows), 1, false), rgb };
}

const charts = [chart(false), chart(true)] as const;

async function select(page: Page) {
  await page.locator("input[type=file]").setInputFiles(charts.map(({ input }) => input));
  await page.getByRole("button", { name: /Open photo 1/i }).click();
  for (const _ of charts) {
    await alignSquareChart(page);
    await button(page, "Use this photo").click();
  }
  await button(page, "Preview 2 selected photos").click();
  await expect(button(page, "Save PNG")).toBeEnabled();
}

async function read(download: Download, name: string, shown?: Buffer) {
  expect(download.suggestedFilename()).toBe(name);
  const bytes = await readFile(await download.path());
  expect(bytes.includes(marker)).toBe(false);
  if (shown) expect(bytes.equals(shown)).toBe(true);
  const sheet = name.includes("4x6");
  const reader = name.endsWith(".jpg") ? readPrintJpeg : readPrintPng;
  const rgb = reader(bytes, sheet ? 1800 : 600, sheet ? 1200 : 600);
  if (sheet) checkMargins(rgb, reader === readPrintJpeg ? 6 : 0);
  return rgb;
}

function compare(actual: Buffer, expected: Buffer, tolerance: number) {
  expect(actual.length).toBe(expected.length);
  let max = 0;
  for (let p = 0; p < actual.length; p++) {
    max = Math.max(max, Math.abs(actual.readUInt8(p) - expected.readUInt8(p)));
  }
  expect(max).toBeLessThanOrEqual(tolerance);
}

function tile(sheet: Buffer, x: number) {
  const rgb = Buffer.alloc(600 * 600 * 3);
  for (let y = 0; y < 600; y++) {
    const start = ((300 + y) * 1800 + x) * 3;
    sheet.copy(rgb, y * 1800, start, start + 1800);
  }
  return rgb;
}

test("a single JPEG sheet keeps both copies clean and the labeled scale outside them", async ({
  context,
}) => {
  const { page, close } = await openPrivate(context, root, true);
  await page.locator("input[type=file]").setInputFiles(charts[0].input);
  await alignSquareChart(page);
  await button(page, "Use this photo").click();
  await format(page).selectOption("JPEG");
  const pending = page.waitForEvent("download");
  await button(page, "Save JPEG").click();
  const sheet = await read(await pending, "picproper-4x6.jpg");
  for (const x of [150, 1050]) compare(tile(sheet, x), charts[0].rgb, 6);
  await close();
});

test("offline downloads match each verified preview, mixed sheet and individual originals", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, subpath, true);
  const urls = await watchDownloadUrls(page);
  const preview = await tracePreview(page);
  await select(page);
  await expect(format(page)).toHaveValue("PNG");
  async function sheet(format: "PNG" | "JPEG") {
    const save = button(page, `Save ${format}`);
    // Full-sheet verification can exceed the default five seconds on a shared runner.
    await expect(save).toBeEnabled({ timeout: 15_000 });
    const shown = await preview(format === "PNG" ? "image/png" : "image/jpeg");
    const pending = page.waitForEvent("download");
    await save.press("Enter");
    return read(await pending, `picproper-4x6.${format === "PNG" ? "png" : "jpg"}`, shown);
  }
  const png = await sheet("PNG");
  compare(tile(png, 150), charts[0].rgb, 0);
  compare(tile(png, 1050), charts[1].rgb, 0);
  expect(await urls.evaluate((active) => active.size)).toBe(1);
  await format(page).selectOption("JPEG");
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  const jpeg = await sheet("JPEG");
  compare(jpeg, png, 6);
  await check();

  await page.getByRole("radio", { name: "Individual" }).check();
  for (const [kind, ext, mime, tolerance] of [
    ["JPEG", "jpg", "image/jpeg", 6],
    ["PNG", "png", "image/png", 0],
  ] as const) {
    await format(page).selectOption(kind);
    await expect(button(page, `Save ${kind}`)).toBeEnabled();
    expect(await urls.evaluate((active) => active.size)).toBe(0);
    await expect(page.getByText(/Save separately/)).toHaveCount(0);
    const displayed = await preview(mime);
    const received: Download[] = [];
    const collect = (item: Download) => received.push(item);
    page.on("download", collect);
    await button(page, "Save all 2 photos").click();
    await expect.poll(() => received.length).toBe(2);
    page.off("download", collect);
    for (const [index, { rgb }] of charts.entries()) {
      const name = `picproper-2x2-${index + 1}.${ext}`;
      const item = received.find((download) => download.suggestedFilename() === name);
      if (!item) throw new Error("Missing individual file");
      compare(await read(item, name, index ? undefined : displayed), rgb, tolerance);
    }
    expect(await urls.evaluate((active) => active.size)).toBe(2);
    await check();
  }
  await format(page).selectOption("JPEG");
  await expect(button(page, "Save JPEG")).toBeEnabled();
  await button(page, "Start over · Remove all photos").click();
  await select(page);
  await expect(format(page)).toHaveValue("PNG");
  await close();
});

test("format changes discard delayed verification and cancel a pending Save all", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, root);
  const downloads: Download[] = [];
  page.on("download", (item) => downloads.push(item));
  await select(page);
  const stale = await stallDecode(page);
  await format(page).selectOption("JPEG");
  await expect.poll(() => stale.evaluate((gate) => gate.width())).toBe(1800);
  await expect(button(page, "Save JPEG")).toBeDisabled();
  await expect(page.locator("canvas")).toBeHidden();
  await format(page).selectOption("PNG");
  await expect(button(page, "Save PNG")).toBeEnabled();
  await stale.evaluate((gate) => gate.release());
  await expect.poll(() => stale.evaluate((gate) => gate.width())).toBe(0);

  await page.getByRole("radio", { name: "Individual" }).check();
  await format(page).selectOption("JPEG");
  await expect(button(page, "Save JPEG")).toBeEnabled();
  // Switch back immediately while PNG work can still be in flight.
  for (let i = 0; i < 6; i++) {
    await format(page).selectOption("PNG");
    await format(page).selectOption("JPEG");
    await expect(button(page, "Save JPEG")).toBeEnabled();
  }
  await check();
  const pending = await stallDecode(page);
  await button(page, "Save all 2 photos").click();
  await expect.poll(() => pending.evaluate((gate) => gate.width())).toBe(600);
  await format(page).selectOption("PNG");
  await pending.evaluate((gate) => gate.release());
  await expect.poll(() => pending.evaluate((gate) => gate.width())).toBe(0);
  await expect(button(page, "Save PNG")).toBeEnabled();
  await expect(page.getByText(/Save separately/)).toHaveCount(0);
  expect(downloads).toEqual([]);
  const current = page.waitForEvent("download");
  await button(page, "Save PNG").click();
  compare(await read(await current, "picproper-2x2-1.png"), charts[0].rgb, 0);
  await close();
  expect(downloads).toHaveLength(1);
});

test("a failed JPEG never falls back to PNG and copy changes replace the verified file", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, root);
  const urls = await watchDownloadUrls(page);
  await select(page);
  const downloads: Download[] = [];
  page.on("download", (item) => downloads.push(item));
  const verification = await stallDecode(page, true);
  await format(page).selectOption("JPEG");
  // Give only full-sheet preparation the longer budget, not the error UI.
  await expect
    .poll(() => verification.evaluate((gate) => gate.decoded()), { timeout: 15_000 })
    .toEqual({ type: "image/jpeg", width: 1800, height: 1200 });
  await expect(button(page, "Save JPEG")).toBeDisabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await verification.evaluate((gate) => gate.release());
  await expect(page.getByRole("alert")).toContainText("Couldn’t verify the JPEG");
  await expect(format(page)).toHaveValue("JPEG");
  await expect(page.getByRole("button", { name: /Save (PNG|JPEG)/ })).toHaveCount(0);
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  expect(downloads).toEqual([]);
  await check();
  await button(page, "Try again").click();
  const original = page.waitForEvent("download");
  await button(page, "Save JPEG").click();
  await read(await original, "picproper-4x6.jpg");
  expect(await urls.evaluate((active) => active.size)).toBe(1);
  await page.getByText("Print copies").click();
  await page.getByRole("combobox", { name: "Copies of Photo 1" }).selectOption("2");
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  await expect(page.getByText(/Photo 1 twice/)).toBeVisible();
  const updated = page.waitForEvent("download");
  await button(page, "Save JPEG").click();
  const sheet = await read(await updated, "picproper-4x6-1.jpg");
  for (const x of [150, 1050]) compare(tile(sheet, x), charts[0].rgb, 6);
  await button(page, "Next sheet").click();
  await expect(page.getByText(/Photo 2 twice · 1 spare/)).toBeVisible();
  const spare = page.waitForEvent("download");
  await button(page, "Save JPEG").click();
  const last = await read(await spare, "picproper-4x6-2.jpg");
  for (const x of [150, 1050]) compare(tile(last, x), charts[1].rgb, 6);
  await button(page, "Start over · Remove all photos").click();
  expect(await urls.evaluate((active) => active.size)).toBe(0);
  await close();
  expect(downloads).toHaveLength(3);
});
