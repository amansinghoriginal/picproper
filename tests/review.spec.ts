import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { tabTo } from "./accessibility";
import { png } from "./charts";

test.use({ hasTouch: true });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tile = (page: Page) => page.getByRole("img", { name: /Square crop/ }).locator("canvas");
const decision = (page: Page) => page.getByRole("button", { name: /^Use / });

async function align(page: Page, { size = 1600, eyes = 0.45, crown = 0.2, chin = 0.7 } = {}) {
  await page.goto("http://127.0.0.1:4174/picproper/");
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
  await page.locator("input[type=file]").setInputFiles(png(1, size, size));
  const board = page.getByRole("button", { name: /^Place / });
  const box = await board.boundingBox();
  if (!box) throw new Error("No alignment board");
  for (const [x, y] of [
    [0.4, eyes],
    [0.6, eyes],
    [0.5, crown],
    [0.5, chin],
  ] as const) {
    await board.tap({ position: { x: x * box.width, y: y * box.height } });
  }
}

test("review shows original pixels, optional checks and an accessible 100% view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await align(page);
  // A crop made from the preview would now be empty.
  await page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  });
  await button(page, "Confirm four points").tap();
  await expect(page.getByRole("heading", { name: "Review your crop" })).toBeFocused();
  await expect(page.locator(".prompt")).toContainText("both eyes open");
  const pixels = await tile(page).evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Missing crop");
    return [
      canvas.width,
      canvas.height,
      ...[0, 599].flatMap((y) => [0, 599].map((x) => [...context.getImageData(x, y, 1, 1).data])),
    ];
  });
  expect(pixels).toEqual([
    600,
    600,
    [255, 0, 0, 255],
    [0, 255, 0, 255],
    [0, 0, 255, 255],
    [255, 255, 0, 255],
  ]);
  await expect(page.locator(".guides")).toHaveCount(0);
  await expect(page.getByText(/Head height/)).not.toBeVisible();
  await page.getByText("Measurements and checks").tap();
  await expect(page.getByText(/Checked: all points/)).toBeVisible();
  await expect(page.getByText(/Not checked: sharpness/)).toBeVisible();
  await expect(page.getByText(/Not checked: sharpness/)).toContainText(
    "other people, head turns, expression, glasses, obstructions or likeness",
  );
  await expect(page.getByText("Eye band: In range")).toBeVisible();
  await button(page, "Use this photo").tap();
  await button(page, "Back to review").tap();
  await button(page, "Inspect at 100%").tap();
  const view = page.getByRole("region", { name: /100% inspection/ });
  await expect(tile(page)).toHaveCSS("width", "600px");
  await view.focus();
  await expect(view).toBeFocused();
  expect(await view.evaluate((node) => node.scrollLeft > 0 && node.scrollTop > 0)).toBe(true);
  await button(page, "Adjust framing").tap();
  await expect(page.locator(".guides .green")).toBeVisible();
  await button(page, "Hide guides").tap();
  await expect(page.locator(".guides")).toHaveCount(0);
  await button(page, "Fit crop").tap();
  for (const width of [320, 761, 1366]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByText(/Crop selected/)).toBeVisible();
  }
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
});

test("eye height is only a tip; framing changes revoke selection and cannot leave empty corners", async ({
  page,
}) => {
  await align(page, { eyes: 0.55 });
  await button(page, "Confirm four points").click();
  await expect(page.getByText(/Tip: The eyes/)).toBeVisible();
  await button(page, "Use this photo").click();
  await button(page, "Back to review").click();
  await button(page, "Adjust framing").click();
  await expect(page.getByText("Eye band: Out of range")).toBeVisible();
  await expect(page.locator(".guides .amber")).toBeVisible();
  await button(page, "Move right").click();
  await expect(page.getByText(/Crop selected/)).toHaveCount(0);
  await expect(page.getByText("3.0 px right")).toBeVisible();
  await button(page, "Rotate left").click();
  await expect(page.getByText("-0.5°", { exact: true }).last()).toBeVisible();
  await button(page, "Use this photo").click();
  await button(page, "Back to review").click();
  await button(page, "Adjust framing").click();
  const zoom = page.getByRole("slider", { name: /Zoom/ });
  await zoom.press("Home");
  await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
  await expect(tile(page)).toHaveCount(0);
  await expect(decision(page)).toHaveCount(0);
  await zoom.press("End");
  await expect(page.getByRole("alert")).toContainText("marked point is outside");
  await expect(decision(page)).toHaveCount(0);
  await button(page, "Reset framing").click();
  await expect(button(page, "Use this photo")).toBeVisible();
  await expect(page.getByText(/Crop selected/)).toHaveCount(0);
});

test("one override covers all warnings, not a new age, mark or photo", async ({ page }) => {
  await align(page, { size: 500, eyes: 0.3, crown: 0.015, chin: 0.55 });
  await button(page, "Confirm four points").click();
  await expect(page.getByText(/Warning: this photo may be rejected/)).toBeVisible();
  await expect(page.getByText(/Too little space/)).toBeVisible();
  await expect(page.getByText(/larger original/)).toBeVisible();
  await expect(decision(page)).toHaveCount(1);
  await expect(decision(page)).toHaveAccessibleDescription(
    /may be rejected.*Too little space.*larger original/,
  );
  await button(page, "Use anyway").click();
  await button(page, "Back to review").click();
  await expect(page.getByText(/selected despite warnings/)).toBeVisible();
  await expect(decision(page)).toHaveCount(0);
  await page.getByText("Photo tips · Adult").click();
  await expect(page.getByText(/still looks like the applicant/)).toBeVisible();
  await expect(page.getByText(/religious or medical head covering/)).toContainText(
    "measure to the skull",
  );
  await expect(page.getByText(/documentation requirements/)).toContainText(
    "doesn’t need your reasons or documents",
  );
  await page.getByRole("radio", { name: "Child" }).check();
  await expect(page.locator(".prompt")).toContainText("child faces forward");
  await expect(button(page, "Use anyway")).toBeEnabled();
  await page.getByRole("radio", { name: "Baby" }).check();
  await expect(page.getByText(/Closed eyes/)).toBeVisible();
  await expect(page.locator(".prompt")).toContainText("eyes can be closed");
  await button(page, "Use anyway").click();
  await button(page, "Back to review").click();
  await button(page, "Edit points").click();
  await button(page, "Back to review").click();
  await expect(page.getByText(/selected despite warnings/)).toBeVisible();
  await button(page, "Edit points").click();
  await page.keyboard.press("ArrowDown");
  await button(page, "Confirm four points").click();
  await button(page, "Use anyway").click();
  await page.locator("input[type=file]").setInputFiles(png());
  await expect(page.getByRole("heading", { name: "Align your photo" })).toBeVisible();
  await expect(page.getByText(/Crop selected/)).toHaveCount(0);
});

test("an unreadable original blocks even a warning override, with a fresh retry", async ({
  page,
}) => {
  await align(page, { size: 500 });
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = async () => {
      window.createImageBitmap = decode;
      throw new DOMException("Decoder failed", "InvalidStateError");
    };
  });
  await button(page, "Confirm four points").click();
  await expect(page.getByRole("alert")).toContainText("fresh copy");
  await expect(decision(page)).toHaveCount(0);
  await expect(tile(page)).toHaveCount(0);
  await tabTo(page, button(page, "Try again"));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Review your crop" })).toBeFocused();
  await expect(button(page, "Use anyway")).toBeVisible();
});
