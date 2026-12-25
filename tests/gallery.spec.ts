import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { enlargeText, tabTo } from "./accessibility";
import { jpegChart, png } from "./charts";
import { gridChart } from "./gridChart";
import { readMatchingSheet } from "./phone";
import { stallDecode } from "./printTest";
import { openPrivate, root, subpath } from "./privacy";

test.use({ hasTouch: true });

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const picker = (page: Page) => page.locator("input[type=file]");
const thumbnails = (page: Page) => page.getByRole("list", { name: "Photos" }).locator("canvas");

for (const target of ["Open Photo 1", "Remove photo 3", "Help"]) {
  test(`late gallery failure keeps a visible focus target after tabbing to ${target}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await page.goto(root);
    await expect(button(page, "Choose a photo")).toBeEnabled();
    if (target === "Open Photo 1") await enlargeText(page);
    await picker(page).setInputFiles([png(1), png(2)]);
    await expect(button(page, "Add photos")).toBeEnabled();
    const gate = await stallDecode(page, true);
    await picker(page).setInputFiles(png(3));
    await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(96);
    const control = button(page, target);
    await tabTo(page, control);
    await gate.evaluate((probe) => probe.release());
    await expect(page.getByRole("alert")).toContainText("File 1:");
    const expected =
      target === "Remove photo 3" ? page.getByRole("heading", { name: "Your photos" }) : control;
    await expect(expected).toBeFocused();
    await expect(expected).toBeInViewport();
  });
}

test("limits apply at selection, not on resize; a phone can still open every photo", async ({
  page,
}) => {
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  for (const [width, count, kept] of [
    [390, 6, 6],
    [919, 7, 6],
    [920, 12, 12],
    [1366, 13, 12],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByText(`Choose up to ${kept} photos`, { exact: false })).toBeVisible();
    await picker(page).setInputFiles(Array.from({ length: count }, (_, i) => png(1, 96 + 2 * i)));
    await expect(thumbnails(page)).toHaveCount(kept);
    await expect(button(page, "Add photos")).toBeDisabled();
    await expect(page.getByRole("heading", { name: "Your photos" })).toBeFocused();
    if (count > kept)
      await expect(page.getByRole("alert")).toContainText(`first ${kept} of ${count}`);
    else await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (count === 12) {
      await page.setViewportSize({ width: 320, height: 740 });
      await expect(page.getByText(/All 12 photos kept/)).toBeVisible();
      await expect(button(page, "Add photos")).toBeDisabled();
      await expect(thumbnails(page)).toHaveCount(12);
      const [first, second, third] = await thumbnails(page).evaluateAll((nodes) =>
        nodes.map((node) => node.getBoundingClientRect().top),
      );
      expect(first).toBe(second);
      expect(third).not.toBe(first);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
      await button(page, /Open photo 12/i).tap();
      await expect(page.locator("canvas")).toHaveAttribute("width", "118");
      await button(page, /All photos/).tap();
      await button(page, "Remove photo 12").tap();
      await expect(button(page, "Add photos")).toBeDisabled();
      await page.setViewportSize({ width: 920, height: 800 });
      await expect(button(page, "Add photos")).toBeEnabled();
      await picker(page).setInputFiles([png(6), png(1)]);
      await expect(page.getByRole("alert")).toContainText("first 1 of 2");
      await expect(thumbnails(page).last()).toHaveAttribute("width", "64");
    }
    await button(page, "Start over").click();
    await expect(button(page, "Choose a photo")).toBeFocused();
  }
});

test("removing a loading and a queued photo releases stale work and keeps good files offline", async ({
  context,
}) => {
  const { page, check, simulatePagehide, close } = await openPrivate(context, subpath, true);
  const gate = await page.evaluateHandle(() => {
    let release = () => {};
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    const images: ImageBitmap[] = [];
    let overlap = false;
    window.createImageBitmap = new Proxy(window.createImageBitmap, {
      async apply(target, receiver, args) {
        if (images.some((image) => image.width)) overlap = true;
        const bitmap = await Reflect.apply(target, receiver, args);
        images.push(bitmap);
        if (images.length === 1) await resume;
        if (images.length === 2) {
          bitmap.close();
          throw new Error("Synthetic decode failure");
        }
        return bitmap;
      },
    });
    return { release, state: () => ({ widths: images.map((image) => image.width), overlap }) };
  });
  await picker(page).setInputFiles([png(1), png(2), png(3), png(4), png(6)]);
  await expect.poll(() => gate.evaluate((probe) => probe.state().widths)).toEqual([96]);
  await button(page, "Remove photo 2").click();
  await button(page, "Remove photo 1").click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await check();
  await gate.evaluate((probe) => probe.release());
  await expect(page.getByRole("alert")).toContainText("File 3:");
  await expect(thumbnails(page)).toHaveCount(2);
  expect(await gate.evaluate((probe) => probe.state())).toEqual({
    widths: [0, 0, 0, 0],
    overlap: false,
  });
  const images = await page.evaluateHandle(() => [...document.querySelectorAll("canvas")]);
  const widths = () => images.evaluate((nodes) => nodes.map((node) => node.width));
  expect(await widths()).toEqual([96, 64]);
  await check();
  await button(page, "Remove photo 1").click();
  expect(await widths()).toEqual([0, 64]);
  await check();
  await simulatePagehide();
  expect(await widths()).toEqual([0, 0]);
  await close();
});

async function mark(page: Page, direction: string) {
  await page.keyboard.press(`Shift+Arrow${direction}`);
  await page.keyboard.press("Enter");
}

async function approve(page: Page) {
  for (const direction of ["Left", "Right", "Up", "Down"]) await mark(page, direction);
  await button(page, "Confirm four points").click();
  await button(page, "Use anyway").click();
}

test("leaving a stalled sheet preserves the selected phone photo for an offline retry", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, subpath, true);
  const [worker] = page.workers();
  if (!worker) throw new Error("Missing compression worker");
  await worker.evaluate(() => {
    self.onmessage = () => Reflect.set(self, "stalled", true);
  });
  const compatible = { ...(await jpegChart(page))(1), mimeType: "image/heif" };
  await picker(page).setInputFiles([
    compatible,
    { ...compatible, buffer: gridChart.subarray(0, 12) },
    png(6),
  ]);
  await expect(page.getByRole("alert")).toContainText(/File 2:.*high-quality JPEG/);
  await expect(thumbnails(page)).toHaveCount(2);
  expect((await picker(page).getAttribute("accept"))?.split(",")).toEqual(
    expect.arrayContaining(["image/heic", "image/heif", ".heic", ".heif"]),
  );
  await check();
  await button(page, "Continue with photo 1").click();
  await approve(page);
  await button(page, "Skip photo").click();
  await button(page, "Preview photo 1").click();
  await expect.poll(() => worker.evaluate(() => Reflect.get(self, "stalled"))).toBe(true);
  await button(page, /All photos/).click();
  expect(await page.evaluate(() => window.workerAudit)).toMatchObject({
    stopped: true,
    replies: 0,
  });
  await check();
  await button(page, "Preview photo 1").click();
  const downloading = page.waitForEvent("download");
  await button(page, "Save PNG").click();
  const download = await downloading;
  readMatchingSheet(await readFile(await download.path()));
  await check();
  await button(page, "Start over").click();
  await expect(button(page, "Choose a photo")).toBeFocused();
  await expect(page.locator("canvas")).toHaveCount(0);
  await close();
});

test("add to one photo, skip, revisit, auto-advance and save a selected photo", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, root);
  await page.setViewportSize({ width: 390, height: 844 });
  await picker(page).setInputFiles(png());
  await expect(button(page, "Place left eye")).toBeFocused();
  await mark(page, "Left");
  await button(page, "Add or manage photos").tap();
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Add photos").tap();
  await (await chooser).setFiles([png(2), png(3)]);
  await expect(thumbnails(page)).toHaveCount(3);
  await check();
  await button(page, "Continue with photo 1").press("Enter");
  await expect(button(page, "Place right eye")).toBeFocused();
  await button(page, "Skip photo").tap();
  await expect(button(page, /All photos · 2 of 3/)).toBeVisible();
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(button(page, "Place left eye")).toBeFocused();
  await approve(page);
  await expect(button(page, /All photos · 3 of 3/)).toBeVisible();
  await expect(button(page, "Place left eye")).toBeFocused();
  await approve(page);
  await expect(page.getByText(/3 photos · 2 selected · 1 skipped/)).toBeVisible();
  await check();
  await button(page, "Preview 2 selected photos").tap();
  await expect(button(page, "Save PNG")).toBeEnabled();
  await button(page, /All photos/).tap();
  await button(page, /Open photo 1/i).tap();
  await expect(button(page, "Place right eye")).toBeFocused();
  await button(page, "Undo").tap();
  await expect(page.getByText(/0 of 4 placed/)).toBeVisible();
  await approve(page);
  await expect(page.getByText(/3 photos · 3 selected/)).toBeVisible();
  await button(page, /Open photo 2/i).tap();
  await button(page, "Edit points").tap();
  await page.keyboard.press("ArrowUp");
  await button(page, /All photos/).tap();
  await expect(page.getByText(/3 photos · 2 selected/)).toBeVisible();
  await button(page, /Open photo 3/i).tap();
  await button(page, "Preview print sheet").tap();
  await expect(button(page, "Save PNG")).toBeEnabled();
  await button(page, /All photos/).tap();
  await page.getByRole("radio", { name: "Baby" }).tap();
  await expect(page.getByText(/3 photos · 0 selected/)).toBeVisible();
  await button(page, /Open photo 3/i).tap();
  await expect(button(page, "Use anyway")).toBeEnabled();
  await expect(button(page, "Preview print sheet")).toHaveCount(0);
  await check();
  await button(page, "Start over").tap();
  await close();
});
