import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { checkLayout } from "./accessibility";
import { jpegChart, marker, png } from "./charts";
import { alignSquareChart, stallDecode } from "./printTest";
import { openPrivate, root, subpath, watchDownloadUrls } from "./privacy";
import { readPrintJpeg } from "./readPrintJpeg";
import { readPrintPng } from "./readPrintPng";

test.use({ hasTouch: true });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const picker = (page: Page) => page.locator("input[type=file]");

async function layout(page: Page, heading: string) {
  await expect(page.getByRole("heading")).toHaveText(heading);
  const result = await page.evaluate(() => {
    const photo = document.querySelector(".workspace")?.getBoundingClientRect();
    const controls = document.querySelector(".placement")?.getBoundingClientRect();
    if (!photo || !controls) throw new Error("Missing editor");
    return {
      overflow:
        document.documentElement.scrollWidth > document.documentElement.clientWidth ||
        document.body.scrollWidth > document.body.clientWidth,
      scrolled: scrollY > 0,
      fits: innerWidth <= 760 ? photo.bottom <= controls.top : photo.right <= controls.left,
    };
  });
  expect(result).toEqual({ overflow: false, scrolled: false, fits: true });
}

async function download(page: Page, name: string) {
  const jpeg = name.endsWith(".jpg");
  const save = button(page, jpeg ? "Save JPEG" : "Save PNG");
  await expect(save).toBeEnabled();
  const pending = page.waitForEvent("download");
  await save.tap();
  const file = await pending;
  expect(file.suggestedFilename()).toBe(`picproper-${name}`);
  const bytes = await readFile(await file.path());
  expect(bytes.includes(marker)).toBe(false);
  return jpeg ? readPrintJpeg(bytes, 600, 600) : readPrintPng(bytes, 1800, 1200);
}

test("phone controls reflow at 200% text without clipping labels or scrolling sideways", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await checkLayout(page);
  await picker(page).setInputFiles(png(1, 1000, 1000));
  await expect(button(page, "Place left eye")).toBeFocused();
  await checkLayout(page);
  const controls = page.locator("header button, .tools button, .points button");
  await expect(controls).toHaveCount(10);
  expect(
    await controls.evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        const box = node.getBoundingClientRect();
        const text = document.createRange();
        for (const child of node.childNodes) {
          if (child.nodeType !== Node.TEXT_NODE) continue;
          text.selectNodeContents(child);
          for (const line of text.getClientRects()) {
            if (
              line.left < box.left - 1 ||
              line.right > box.right + 1 ||
              box.left < 0 ||
              box.right > document.body.clientWidth
            )
              return [child.textContent];
          }
        }
        return [];
      }),
    ),
  ).toEqual([]);
  await alignSquareChart(page);
  await button(page, "Adjust framing").tap();
  await expect(page.getByRole("slider", { name: "Zoom" })).toBeVisible();
  await button(page, "Zoom in").tap();
  await expect(page.getByText("101%")).toBeVisible();
  await checkLayout(page);
  await button(page, "Use this photo").tap();
  await expect(button(page, "Save PNG")).toBeEnabled();
  await page.getByText("Print copies").tap();
  await checkLayout(page);
  await button(page, "Add or manage photos").tap();
  await picker(page).setInputFiles(png());
  await expect(page.getByRole("listitem").locator("canvas")).toHaveCount(2);
  await checkLayout(page);
});

function tile(sheet: Buffer, x: number) {
  const rgb = Buffer.alloc(600 * 600 * 3);
  for (let y = 0; y < 600; y++) {
    const start = ((300 + y) * 1800 + x) * 3;
    sheet.copy(rgb, y * 1800, start, start + 1800);
  }
  return rgb;
}

for (const [width, height, url] of [
  [320, 640, root],
  [1280, 800, subpath],
] as const) {
  test(`mixed personal batch at ${width}px: correct, override and save both sheets and three files`, async ({
    context,
  }) => {
    const { page, check, close } = await openPrivate(context, url, true);
    await page.setViewportSize({ width, height });
    await page.getByText("Photo tips", { exact: true }).tap();
    await expect(page.getByText(/not online renewal/)).toBeVisible();
    await expect(page.getByText(/high-quality sRGB/)).toBeVisible();
    const choose = page.waitForEvent("filechooser");
    await button(page, "Choose a photo").tap();
    const jpeg = await jpegChart(page);
    await (await choose).setFiles([
      png(1, 1000, 1000),
      jpeg(2),
      png(1, 96, 64, true),
      png(3, 1000, 1000),
    ]);
    await expect(page.getByRole("alert")).toContainText("File 3:");
    await expect(page.getByRole("listitem").locator("canvas")).toHaveCount(3);
    await layout(page, "Your photos");
    await check();
    await button(page, "Continue with photo 1").tap();
    await layout(page, "Align your photo");
    await alignSquareChart(page);
    await layout(page, "Review your crop");
    await button(page, "Use this photo").tap();
    await button(page, /All photos · 2 of 3/).tap();
    await button(page, /Open photo 1 Selected/i).tap();
    await button(page, "Adjust framing").tap();
    await button(page, "Zoom in").tap();
    await expect(button(page, "Preview print sheet")).toHaveCount(0);
    await expect(page.getByText(/101%/)).toBeVisible();
    await button(page, "Use this photo").tap();
    await alignSquareChart(page);
    await expect(page.getByText(/Warning: this photo may be rejected/)).toBeVisible();
    await expect(page.getByText(/larger original/)).toBeVisible();
    await button(page, "Use anyway").tap();
    await alignSquareChart(page);
    await button(page, "Use this photo").tap();
    await button(page, "Preview 3 selected photos").tap();
    await layout(page, "Save your photos");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Sheet 1 of 2")).toBeVisible();
    const first = await download(page, "4x6-1.png");
    await button(page, "Next sheet").tap();
    await expect(page.getByText(/Photo 3 twice · 1 spare/)).toBeVisible();
    const last = await download(page, "4x6-2.png");
    const photos = [tile(first, 150), tile(first, 1050), tile(last, 150)] as const;
    expect(photos[0].readUIntBE(0, 3)).toBe(0xff0000);
    expect(photos[1].readUInt8(0)).toBeLessThan(6);
    expect(photos[1].readUInt8(1)).toBeGreaterThan(249);
    expect(photos[1].readUInt8(2)).toBeLessThan(6);
    expect(photos[2].readUIntBE(0, 3)).toBe(0xffff00);
    expect(tile(last, 1050).equals(photos[2])).toBe(true);
    await check();
    await button(page, "Previous sheet").tap();
    await page.getByRole("radio", { name: "Individual" }).tap();
    await page.getByRole("combobox", { name: "File format" }).selectOption("JPEG");
    for (const [index, expected] of photos.entries()) {
      if (index) await button(page, "Next photo").tap();
      const actual = await download(page, `2x2-${index + 1}.jpg`);
      let error = 0;
      for (let i = 0; i < expected.length; i++)
        error = Math.max(error, Math.abs(actual.readUInt8(i) - expected.readUInt8(i)));
      expect(error).toBeLessThanOrEqual(6);
    }
    await check();
    await button(page, /^All photos$/).tap();
    await expect(page.getByText(/3 photos · 3 selected/)).toBeVisible();
    await button(page, "Start over").tap();
    await expect(button(page, "Choose a photo")).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await close();
  });
}

test("samples use unmarked drawings, real review and verified output without a personal picker", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, subpath, true);
  const urls = await watchDownloadUrls(page);
  for (const [age, width] of [
    ["Baby", 320],
    ["Child", 760],
    ["Adult", 761],
  ] as const) {
    await page.setViewportSize({ width, height: 740 });
    await page.getByRole("radio", { name: age }).tap();
    await button(page, "Try 3 samples").tap();
    await expect(page.getByText(`Demo · ${age} drawings`)).toBeVisible();
    await layout(page, "Sample photos");
    await expect(page.getByText(/3 photos · 0 selected/)).toBeVisible();
    await expect(picker(page)).toHaveCount(0);
    await expect(button(page, "Add photos")).toHaveCount(0);
    const canvases = await page.evaluateHandle(() =>
      Array.from(document.querySelectorAll("canvas")),
    );
    await button(page, "Continue with photo 1").tap();
    for (const offset of age === "Baby" ? [0, -24, 20] : [0]) {
      await layout(page, "Align your photo");
      const board = button(page, /^Place /);
      await expect(board).toBeFocused();
      await expect(picker(page)).toHaveCount(0);
      await expect(button(page, "Confirm four points")).toBeDisabled();
      const box = await board.boundingBox();
      if (!box) throw new Error("No sample image");
      for (const [x, y] of [
        [162, 184],
        [238, 184],
        [200, 83],
        [200, age === "Baby" ? 277 : 272],
      ] as const) {
        await board.tap({
          position: { x: (box.width * (x + offset)) / 400, y: (box.height * y) / 400 },
        });
      }
      await button(page, "Confirm four points").tap();
      await layout(page, "Review your crop");
      await expect(page.getByText(/Crop selected/)).toHaveCount(0);
      await button(page, "Use this photo").tap();
    }
    if (age === "Baby") {
      await button(page, "Preview 3 selected photos").tap();
      await layout(page, "Save your photos");
      const sheet = await download(page, "4x6-1.png");
      expect(tile(sheet, 150).equals(tile(sheet, 1050))).toBe(false);
      expect(await urls.evaluate((active) => active.size)).toBe(1);
      await page.getByText("Printing tips").tap();
      await expect(page.getByText(/Measure the black line/)).toBeVisible();
      await button(page, "Privacy").tap();
      const dialog = page.getByRole("dialog", { name: "Privacy" });
      await expect(dialog).toContainText(/finish and save offline/);
      await page.keyboard.press("Escape");
      await expect(button(page, "Privacy")).toBeFocused();
      await check();
    }
    await button(page, "Exit demo").tap();
    await expect(button(page, "Choose a photo")).toBeFocused();
    await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
    expect(await urls.evaluate((active) => active.size)).toBe(0);
    expect(await canvases.evaluate((nodes) => nodes.map((node) => node.width))).toEqual([0, 0, 0]);
    await check();
  }
  await picker(page).setInputFiles(png());
  await expect(button(page, "Place left eye")).toBeFocused();
  await expect(button(page, "Try 3 samples")).toHaveCount(0);
  await expect(button(page, "Undo")).toBeDisabled();
  await close();
});

test("a cancelled sample import cannot replace a later photo, even after page exit", async ({
  context,
}) => {
  const { page, check, close, simulatePagehide } = await openPrivate(context, root);
  for (const exit of [false, true]) {
    const gate = await stallDecode(page);
    await button(page, "Try 3 samples").click();
    await expect.poll(() => gate.evaluate((stall) => stall.width())).toBe(1000);
    if (exit) await simulatePagehide();
    else await button(page, "Exit demo").click();
    await expect(button(page, "Choose a photo")).toBeEnabled();
    await picker(page).setInputFiles(png());
    await gate.evaluate((stall) => stall.release());
    await expect(page.locator("canvas")).toHaveAttribute("width", "96");
    expect(await gate.evaluate((stall) => stall.width())).toBe(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await check();
    await button(page, /start over/i).click();
  }
  await close();
});

test("a failed drawing returns control to the personal picker", async ({ context }) => {
  const { page, check, close } = await openPrivate(context, root, true);
  const drawing = await page.evaluateHandle(() => {
    const prototype = HTMLCanvasElement.prototype;
    const draw = prototype.toDataURL;
    let canvas: HTMLCanvasElement;
    prototype.toDataURL = function () {
      prototype.toDataURL = draw;
      canvas = this;
      return "data:,";
    };
    return () => canvas.width;
  });
  await button(page, "Try 3 samples").tap();
  await expect(page.getByRole("alert")).toContainText("Couldn’t open the samples");
  expect(await drawing.evaluate((width) => width())).toBe(0);
  await picker(page).setInputFiles(png());
  await expect(button(page, "Place left eye")).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await check();
  await close();
});
