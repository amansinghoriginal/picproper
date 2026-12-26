import { expect, type Page, test } from "@playwright/test";
import { png } from "./charts";
import { stallDecode } from "./printTest";
import { subpath } from "./privacy";

test.use({ hasTouch: true });

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const band = (page: Page) => page.locator(".guides rect");

test.beforeEach(async ({ page }) => {
  await page.goto(subpath);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
  await page.locator("input[type=file]").setInputFiles(png(1, 1600, 1600));
  await expect(button(page, "Place left eye")).toBeFocused();
  // Shift steps are 5%: eyes at (40%, 45%) and (60%, 45%), crown at 20%, chin at 70%.
  for (const moves of ["Left Left Up", "Right Right Up", "Up ".repeat(6), "Down ".repeat(4)]) {
    for (const move of moves.trim().split(" ")) await page.keyboard.press(`Shift+Arrow${move}`);
    await page.keyboard.press("Enter");
  }
  await button(page, "Confirm four points").click();
  await expect(button(page, "Use this photo")).toBeEnabled();
  await expect(page.locator(".guides")).toHaveCount(0);
  await button(page, "Adjust crop").tap();
});

async function checkBand(page: Page, color: "green" | "amber") {
  await expect(band(page)).toBeVisible();
  await expect(band(page)).toHaveClass(color);
  const label = page.getByText(color === "green" ? "Eye band: In range" : "Eye band: Out of range");
  await expect(label).toBeVisible();
  await expect(label).toHaveAttribute("aria-live", "polite");
  await expect(label).toHaveAttribute("aria-atomic", "true");
}

async function draft(page: Page, error?: string) {
  await expect(page.getByRole("img", { name: /Editing preview/ })).toBeVisible();
  await expect(button(page, /^(Use |Preview print sheet|Save )/)).toHaveCount(0);
  if (error) {
    await expect(page.getByRole("alert")).toContainText(error);
    await expect(page.getByText("Head height", { exact: true })).toHaveCount(0);
  } else {
    await expect(page.getByText("Preparing crop…")).toBeVisible();
  }
}

const gap = "doesn’t fill the square";
for (const [width, height] of [
  [320, 640],
  [1280, 800],
] as const) {
  test(`the band stays anchored through a drag and delayed render at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const frame = page.locator(".crop-frame");
    await frame.scrollIntoViewIfNeeded();
    const box = await frame.boundingBox();
    if (!box) throw new Error("Missing crop frame");
    const target = await band(page).boundingBox();
    const control = page.getByRole("slider", { name: "Vertical" });
    const position = await control.boundingBox();
    const move = (x: number, y: number) =>
      page.mouse.move(box.x + box.width * (0.5 + x / 600), box.y + box.height * (0.5 + y / 600));
    await checkBand(page, "green");
    const gate = await stallDecode(page);
    await move(0, 0);
    await page.mouse.down();
    for (const [x, y, color, error] of [
      [0, 36, "amber"],
      [0, 120, "amber", gap],
      [0, 0, "green"],
      [120, 0, "green", gap],
      [120, -60, "amber", gap],
      [120, 0, "green", gap],
      [0, 36, "amber"],
    ] as const) {
      await move(x, y);
      await checkBand(page, color);
      await draft(page, error);
      expect(await band(page).boundingBox()).toEqual(target);
      expect(await control.boundingBox()).toEqual(position);
    }
    await page.mouse.up();
    await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(1600);
    await draft(page);
    await checkBand(page, "amber");
    await gate.evaluate((probe) => probe.release());
    await expect(button(page, "Use this photo")).toBeEnabled();
    await checkBand(page, "amber");
    await button(page, "Reset framing").tap();
    await expect(button(page, "Use this photo")).toBeEnabled();
    await checkBand(page, "green");
  });
}

test("zoom, rotation and guide visibility follow the current midpoint, not a late render", async ({
  page,
}) => {
  const gate = await stallDecode(page);
  await button(page, "Move right").tap();
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(1600);
  await draft(page);
  await checkBand(page, "green");
  const zoom = page.getByRole("slider", { name: "Zoom" });
  await zoom.press("Home");
  await draft(page, gap);
  await checkBand(page, "amber");
  await button(page, "Hide guides").tap();
  await expect(page.locator(".guides")).toHaveCount(0);
  await zoom.press("End");
  const outside = "marked point is outside";
  await draft(page, outside);
  await button(page, "Show guides").tap();
  await checkBand(page, "amber");
  // At 250% and 45° neither eye is in the band, but their midpoint is.
  await page.getByRole("slider", { name: "Rotate" }).press("End");
  await gate.evaluate((probe) => probe.release());
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(0);
  await draft(page, outside);
  await checkBand(page, "green");
  await button(page, "Reset framing").tap();
  await expect(button(page, "Use this photo")).toBeEnabled();
  await checkBand(page, "green");
});
