import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { checkLayout, enlargeText, tab, tabTo } from "./accessibility";
import { png } from "./charts";
import { readMatchingSheet } from "./phone";
import { markSquareChart } from "./printTest";
import { root } from "./privacy";

test.use({ viewport: { width: 320, height: 480 }, hasTouch: true });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations).toEqual([]);
}

async function focusRing(target: Locator) {
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(target).toHaveCSS("outline-style", "solid");
  await expect(target).toHaveCSS("outline-width", "3px");
}

for (const [width, height] of [
  [768, 620],
  [320, 480],
] as const) {
  test(`zoom, pan and both eye labels stay visible at ${width} × ${height} with 200% text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(root);
    await expect(button(page, "Choose a photo")).toBeEnabled();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
    await focusRing(button(page, "Place left eye"));
    for (const name of [
      "Zoom in",
      "Pan left",
      "Pan up",
      "Pan down",
      "Pan right",
      "Left eye not placed",
      "Right eye not placed",
    ]) {
      await tab(page);
      const control = button(page, name);
      await focusRing(control);
      if (name.endsWith("eye not placed")) await expect(control).toBeInViewport({ ratio: 0.99 });
      if (name === "Zoom in") {
        await page.keyboard.press("Enter");
        await focusRing(control);
      }
    }
    await checkLayout(page);
  });
}

test("keyboard from file choice through recovery, four missing points and the downloaded sheet", async ({
  page,
  browserName,
}) => {
  await page.goto(root);
  const choose = button(page, "Choose a photo");
  await expect(choose).toBeEnabled();
  await enlargeText(page);
  await checkLayout(page);
  await page.context().setOffline(true);
  await tabTo(page, choose);
  const enter = () => page.keyboard.press("Enter");
  for (const [index, file] of [png(1, 64, 64, true), png(1, 600, 600)].entries()) {
    const picker = page.waitForEvent("filechooser");
    await focusRing(choose);
    await enter();
    await (await picker).setFiles(file);
    if (index === 0) {
      await expect(page.getByRole("alert")).toContainText("fresh copy");
      await expect(choose).toHaveAccessibleDescription(/fresh copy/);
    }
  }
  const board = button(page, "Place left eye");
  await focusRing(board);
  await expect(board).toHaveAccessibleDescription(/Arrow keys.*Enter to place/);
  const progress = page.getByRole("status").filter({ hasText: "of 4 placed" });
  await expect(progress).toContainText("0 of 4 placed");
  await expect(button(page, "Crown not placed")).toBeVisible();
  await checkLayout(page);
  if (browserName === "chromium") {
    await page.emulateMedia({ forcedColors: "active" });
    expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
    await focusRing(board);
    await expect(page.locator(".pin")).toHaveCSS("border-style", "dashed");
    expect(
      await page.locator(".pin").evaluate((node) => {
        const style = getComputedStyle(node);
        return style.borderColor !== style.outlineColor;
      }),
    ).toBe(true);
    await expect(button(page, "Left eye not placed")).toHaveCSS(
      "text-decoration-line",
      "underline",
    );
  }
  await markSquareChart(page);
  await expect(progress).toContainText("4 of 4 placed");
  await expect(button(page, "Crown placed")).toBeVisible();
  await tabTo(page, button(page, "Confirm four points"));
  await enter();
  const review = page.getByRole("heading", { name: "Review your crop" });
  await focusRing(review);
  await expect(review).toHaveAccessibleDescription(/both eyes open/);
  await expect(page.getByRole("status")).toContainText("Crop ready for review");
  await tabTo(page, button(page, "Adjust framing"));
  await enter();
  await expect(page.getByText("Eye band: In range")).toBeVisible();
  await expect(page.locator(".guides path").first()).toHaveAttribute("stroke-dasharray", "9 7");
  await checkLayout(page);
  await tabTo(page, page.getByRole("slider", { name: "Zoom" }));
  await page.keyboard.press("Home");
  await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
  await checkLayout(page);
  await expect(button(page, "Use this photo")).toHaveCount(0);
  await tabTo(page, button(page, "Reset framing"));
  await enter();
  await tabTo(page, button(page, "Use this photo"));
  await enter();
  const sheet = page.getByRole("heading", { name: "Save your sheet" });
  await focusRing(sheet);
  await expect(sheet).toHaveAccessibleDescription(/Photo 1 twice/);
  const save = button(page, "Save PNG");
  await expect(save).toBeEnabled();
  await checkLayout(page);
  await tabTo(page, save);
  await focusRing(save);
  const downloading = page.waitForEvent("download");
  await enter();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("picproper-4x6.png");
  readMatchingSheet(await readFile(await download.path()));
  await expect(page.getByRole("status")).toContainText("Download requested");
  await tabTo(page, button(page, "Remove photo and start over"));
  await enter();
  await focusRing(choose);
});

test("tap-only zoom, pan, correction, inspection and sheet navigation keep the batch in context", async ({
  page,
}) => {
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
  await page.locator("input[type=file]").setInputFiles([png(1, 1200, 1200), png(2)]);
  const gallery = page.getByRole("heading", { name: "Your photos" });
  await expect(button(page, "Add photos")).toBeEnabled();
  const picker = page.waitForEvent("filechooser");
  await button(page, "Add photos").tap();
  await (await picker).setFiles([png(3, 400, 400), png(1, 64, 64, true), png(4, 1200, 1200)]);
  await expect(page.getByRole("alert")).toContainText("File 2:");
  await expect(page.getByRole("listitem").locator("canvas")).toHaveCount(4);
  await expect(gallery).toBeFocused();
  await expect(gallery).toHaveAccessibleDescription("4 photos · 0 selected");
  await scan(page);
  await enlargeText(page);
  await checkLayout(page);
  await button(page, "Continue with photo 1").tap();
  const message = page
    .locator('[aria-live="polite"][aria-atomic="true"]')
    .filter({ hasText: /selected.*skipped/ });
  await expect(message).toHaveText("Photo 1 of 4. 0 selected. 0 skipped.");
  await button(page, "Zoom in").tap();
  const pan = page.getByRole("group", { name: "Pan view" });
  await checkLayout(page);
  const image = page.getByRole("img", { name: "Selected photo" });
  const initialX = await image.evaluate((node) => node.getBoundingClientRect().left);
  await button(page, "Pan right").tap();
  expect(await image.evaluate((node) => node.getBoundingClientRect().left)).toBeLessThan(initialX);
  await button(page, "Pan up").tap();
  await expect(pan).toContainText("100% across, 0% down");
  await expect(button(page, "Pan up")).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "0 of 4 placed" })).toContainText(
    "150% zoom",
  );
  await button(page, "Fit photo").tap();
  const board = page.getByRole("button", { name: /^Place / });
  async function tap(x: number, y: number) {
    const box = await board.boundingBox();
    if (!box) throw new Error("Missing board");
    await board.tap({ position: { x: x * box.width, y: y * box.height } });
  }
  for (const photo of [1, 3, 4]) {
    await tap(0.4, 0.45);
    await tap(0.6, 0.45);
    await tap(0.5, 0.2);
    await tap(0.5, 0.7);
    if (photo === 1) {
      await button(page, "Chin placed").tap();
      await tap(0.5, 0.3);
      await expect(button(page, "Confirm four points")).toBeDisabled();
      await tap(0.5, 0.7);
    }
    await button(page, "Confirm four points").tap();
    if (photo === 1) {
      await button(page, "Inspect at 100%").tap();
      const view = page.getByRole("region", { name: /100% inspection/ });
      const before = await view.evaluate((node) => node.scrollLeft);
      await button(page, "Pan left").tap();
      await expect.poll(() => view.evaluate((node) => node.scrollLeft)).toBeLessThan(before);
      await button(page, "Fit crop").tap();
      await button(page, "Adjust framing").tap();
      await button(page, "Move right").tap();
      await expect(page.getByRole("slider", { name: "Horizontal" })).toHaveAttribute(
        "aria-valuetext",
        "3px",
      );
    }
    if (photo === 3) {
      await expect(button(page, "Use anyway")).toHaveAccessibleDescription(/larger original/);
      await scan(page);
    }
    await button(page, photo === 3 ? "Use anyway" : "Use this photo").tap();
    if (photo === 1) {
      await expect(message).toHaveText("Photo 2 of 4. 1 selected. 0 skipped.");
      await button(page, "Skip photo").tap();
      await expect(message).toHaveText("Photo 3 of 4. 1 selected. 1 skipped.");
    }
  }
  await expect(gallery).toBeFocused();
  await expect(gallery).toHaveAccessibleDescription("4 photos · 3 selected · 1 skipped");
  await button(page, "Preview 3 selected photos").tap();
  const summary = page
    .locator('[aria-live="polite"][aria-atomic="true"]')
    .filter({ hasText: /Sheet/ });
  await expect(summary).toContainText("Photo 1 + Photo 3");
  await button(page, "Next sheet").tap();
  await expect(summary).toContainText("Sheet 2 of 2");
  const save = button(page, "Save PNG");
  await expect(save).toBeEnabled();
  await expect(save).toHaveAccessibleDescription(/Sheet 2 of 2.*Photo 4 twice · 1 spare/);
  await checkLayout(page);
  await button(page, "Previous sheet").tap();
  await expect(summary).toContainText("Sheet 1 of 2");
});

test("enlarged dialogs allow keyboard reading and return to their triggers", async ({
  page,
  browserName,
}) => {
  await page.goto(root);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await enlargeText(page);
  // The default system font is narrower on macOS than on the Linux runner.
  await page.locator(".brand").evaluate((node) => {
    node.style.fontFamily = "Verdana, system-ui";
  });
  await checkLayout(page);
  for (const name of ["Privacy", "Help"]) {
    const trigger = page.getByRole("button", { name: new RegExp(`^${name}`) });
    await tabTo(page, trigger);
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name });
    await focusRing(dialog.getByRole("heading", { name }));
    const close = button(page, "Close");
    const contents = dialog.getByRole("region", { name });
    await tab(page);
    await focusRing(close);
    await tab(page);
    await focusRing(contents);
    const summary = dialog.locator("summary").first();
    await tabTo(page, summary);
    await page.keyboard.press("Enter");
    await checkLayout(page);
    expect(await contents.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await scan(page);
    if (browserName === "chromium") await page.emulateMedia({ forcedColors: "active" });
    await tab(page, true);
    await focusRing(contents);
    await page.keyboard.press("End");
    await expect
      .poll(() =>
        contents.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight),
      )
      .toBeLessThanOrEqual(1);
    await tab(page, true);
    await focusRing(close);
    await expect(close.locator("svg")).toBeVisible();
    await expect(close).toBeInViewport({ ratio: 1 });
    expect(await contents.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await focusRing(trigger);
    await page.keyboard.press("Enter");
    await focusRing(dialog.getByRole("heading", { name }));
    await page.keyboard.press("Escape");
    await focusRing(trigger);
    if (browserName === "chromium") await page.emulateMedia({ forcedColors: "none" });
  }
});
