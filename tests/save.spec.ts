import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { marker, phoneChart, png } from "./charts";
import { readMatchingSheet } from "./phone";
import { subpath } from "./privacy";

test.use({ hasTouch: true });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const sheet = (page: Page) => page.getByRole("img", { name: /Print sheet/ });

async function review(page: Page) {
  await page.goto(subpath);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
  await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
  await expect(button(page, "Place left eye")).toBeFocused();
  // Shift advances 30 pixels. A 360-pixel head with 60 pixels above it fits the whole chart.
  for (const directions of [
    "Left Left Up Up",
    "Right Right Up Up",
    "Up ".repeat(8),
    "Down ".repeat(4),
  ]) {
    for (const direction of directions.trim().split(" ")) {
      await page.keyboard.press(`Shift+Arrow${direction}`);
    }
    await page.keyboard.press("Enter");
  }
  await button(page, "Confirm four points").click();
  await expect(page.getByRole("img", { name: /Square crop/ })).toBeVisible();
  await expect(button(page, "Use this photo")).toBeEnabled();
}

function checkSheet(bytes: Buffer) {
  const rgb = readMatchingSheet(bytes);
  const half = (color: string) => Buffer.alloc(900, Buffer.from(color, "hex"));
  const top = Buffer.concat([half("ff0000"), half("00ff00")]);
  const bottom = Buffer.concat([half("0000ff"), half("ffff00")]);
  for (const x of [150, 1050]) {
    for (let y = 0; y < 600; y++) {
      const start = ((300 + y) * 1800 + x) * 3;
      expect(rgb.subarray(start, start + 1800).equals(y < 300 ? top : bottom)).toBe(true);
    }
  }
}

test("offline rehearsal: tap the four chart targets, save and start over", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(subpath);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
  const input = page.locator("input[type=file]");
  const chart = phoneChart();
  await input.setInputFiles(chart);
  const board = page.getByRole("button", { name: /^Place / });
  const box = await board.boundingBox();
  if (!box) throw new Error("Missing chart");
  for (const [x, y] of [
    [0.4, 0.42],
    [0.6, 0.42],
    [0.5, 0.18],
    [0.5, 0.66],
  ] as const) {
    await board.tap({ position: { x: x * box.width, y: y * box.height } });
  }
  await button(page, "Confirm four points").tap();
  await button(page, "Use this photo").tap();
  const downloading = page.waitForEvent("download");
  await button(page, "Save PNG").tap();
  const download = await downloading;
  readMatchingSheet(await readFile(await download.path()));
  await button(page, "Remove photo and start over").tap();
  await input.setInputFiles(chart);
  await expect(page.getByRole("status").filter({ hasText: "0 of 4 placed" })).toBeVisible();
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(button(page, "Confirm four points")).toBeDisabled();
  await expect(sheet(page)).toHaveCount(0);
});

test("offline save downloads exactly the verified sheet shown on screen", async ({ page }) => {
  await review(page);
  const downloads: string[] = [];
  page.on("download", (item) => downloads.push(item.suggestedFilename()));
  // Trace the actual bitmap drawn to the visible canvas back to its PNG, not just the link.
  const preview = await page.evaluateHandle(() => {
    const sources = new WeakMap<ImageBitmap, Blob>();
    let displayed: Blob | undefined;
    window.createImageBitmap = new Proxy(window.createImageBitmap, {
      async apply(target, receiver, args) {
        const bitmap = await Reflect.apply(target, receiver, args);
        if (args[0] instanceof Blob) sources.set(bitmap, args[0]);
        return bitmap;
      },
    });
    const drawing = CanvasRenderingContext2D.prototype;
    drawing.drawImage = new Proxy(drawing.drawImage, {
      apply(target, receiver, args) {
        if (receiver.canvas.isConnected) displayed = sources.get(args[0]);
        return Reflect.apply(target, receiver, args);
      },
    });
    return async () => {
      if (!displayed) throw new Error("Missing sheet preview bytes");
      return [...new Uint8Array(await displayed.arrayBuffer())];
    };
  });
  await button(page, "Use this photo").tap();
  await expect(page.getByRole("heading", { name: "Save your sheet" })).toBeFocused();
  const save = button(page, "Save PNG");
  await expect(save).toBeEnabled();
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByText(/Measure the black line/)).not.toBeVisible();
  await page.getByText("Printing tips").tap();
  await expect(page.getByText(/Measure the black line/)).toContainText("one inch");
  for (const width of [320, 760, 761, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const box = await sheet(page).boundingBox();
    const action = await save.boundingBox();
    if (!box || !action) throw new Error("Missing preview or save action");
    expect(Math.abs(box.width - 1.5 * box.height)).toBeLessThan(1);
    expect(width <= 760 ? box.y + box.height <= action.y : box.x + box.width <= action.x).toBe(
      true,
    );
    expect(action.height).toBeGreaterThanOrEqual(44);
  }
  const bytes = Buffer.from(await preview.evaluate((read) => read()));
  expect(downloads).toEqual([]);
  const downloading = page.waitForEvent("download");
  await save.press("Enter");
  const download = await downloading;
  expect(await download.failure()).toBeNull();
  expect(downloads).toEqual(["picproper-4x6.png"]);
  const downloaded = await readFile(await download.path());
  expect(downloaded.equals(bytes)).toBe(true);
  checkSheet(downloaded);
  await expect(page.getByRole("status")).toContainText("Check your downloads");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
});

test("failed verification blocks saving; an interrupted request never claims success", async ({
  page,
}) => {
  await review(page);
  await page.evaluate((tag) => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = async () => {
      window.createImageBitmap = decode;
      throw new Error(tag);
    };
    HTMLAnchorElement.prototype.click = () => {
      throw new Error(tag);
    };
  }, marker);
  await button(page, "Use this photo").click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t verify the PNG");
  await expect(sheet(page)).toHaveCount(0);
  await expect(button(page, "Save PNG")).toHaveCount(0);
  await button(page, "Try again").click();
  await button(page, "Save PNG").click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t start the download");
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(page.locator("body")).not.toContainText(marker);
});

test("editing during encoding discards the late verification result", async ({ page }) => {
  await review(page);
  const gate = await page.evaluateHandle(() => {
    let release = () => {};
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    let image: ImageBitmap | undefined;
    const decode = window.createImageBitmap;
    window.createImageBitmap = new Proxy(decode, {
      async apply(target, receiver, args) {
        window.createImageBitmap = decode;
        image = await Reflect.apply(target, receiver, args);
        await resume;
        return image;
      },
    });
    return { release, width: () => image?.width };
  });
  await button(page, "Use this photo").click();
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(1800);
  await expect(button(page, "Save PNG")).toBeDisabled();
  const old = await page.waitForSelector("canvas", { state: "attached" });
  await button(page, "Back to review").click();
  await button(page, "Adjust framing").click();
  await button(page, "Zoom in").click();
  await expect(button(page, "Use anyway")).toBeVisible();
  await gate.evaluate((probe) => probe.release());
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(0);
  expect(await old.evaluate((canvas) => canvas.width)).toBe(0);
  await expect(button(page, "Save PNG")).toHaveCount(0);
  await expect(button(page, "Preview print sheet")).toHaveCount(0);
  await button(page, "Use anyway").click();
  await expect(button(page, "Save PNG")).toBeEnabled();
  await page.locator("input[type=file]").setInputFiles(png());
  await expect(button(page, "Place left eye")).toBeFocused();
  await expect(sheet(page)).toHaveCount(0);
  await expect(button(page, "Save PNG")).toHaveCount(0);
});
