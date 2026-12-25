import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { png } from "./charts";

test.use({ hasTouch: true });

const board = (page: Page) => page.getByRole("button", { name: /^Place / });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const confirm = (page: Page) => button(page, "Confirm four points");
const status = (page: Page) => page.getByRole("status").filter({ hasText: /of 4 placed/ });

async function open(page: Page, file = png(1, 200, 200)) {
  await page.goto("http://127.0.0.1:4174/picproper/");
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(board(page)).toBeFocused();
}

async function bounds(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Missing target");
  return box;
}

async function tap(page: Page, x: number, y: number) {
  const { width, height } = await bounds(board(page));
  await board(page).tap({ position: { x: x * width, y: y * height } });
}

async function tabTo(page: Page, control: Locator) {
  // Safari on macOS uses Option-Tab to include buttons in the focus order.
  const option = process.platform === "darwin" && test.info().project.use.browserName === "webkit";
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press(option ? "Alt+Tab" : "Tab");
    if (await control.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("Control not reachable by Tab");
}

test("keyboard aims missing points, nudges, confirms, undoes and clears", async ({ page }) => {
  await open(page);
  await expect(status(page)).toContainText("Left eye selected, not placed");
  for (const direction of ["Left", "Right", "Up", "Down"]) {
    await expect(confirm(page)).toBeDisabled();
    await page.keyboard.press(`Shift+Arrow${direction}`);
    await page.keyboard.press(direction === "Right" ? "Space" : "Enter");
  }
  await expect(status(page)).toContainText("4 of 4 placed");
  await expect(status(page)).not.toContainText("confirmed");
  await tabTo(page, confirm(page));
  await page.keyboard.press("Enter");
  await tabTo(page, button(page, "Edit points"));
  await page.keyboard.press("Enter");
  await expect(status(page)).toContainText("Four points confirmed");

  await tabTo(page, button(page, "Left eye placed"));
  await page.keyboard.press("Enter");
  await expect(board(page)).toBeFocused();
  await expect(status(page)).toContainText("90 across, 100 down");
  await page.keyboard.press("ArrowUp");
  await expect(status(page)).toContainText("90 across, 99 down");
  await expect(confirm(page)).toBeEnabled();
  await tabTo(page, button(page, "Undo"));
  await page.keyboard.press("Enter");
  await expect(status(page)).toContainText("90 across, 100 down");
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(confirm(page)).toBeEnabled();
  await tabTo(page, button(page, "Reset points"));
  await page.keyboard.press("Enter");
  await expect(board(page)).toBeFocused();
  await expect(status(page)).toContainText("0 of 4 placed");
  await expect(confirm(page)).toBeDisabled();
});

async function pinPositions(page: Page) {
  const photo = await bounds(page.getByRole("img", { name: "Selected photo" }));
  return page.locator(".pin:not(.aim)").evaluateAll(
    (pins, image) =>
      pins.map((pin) => {
        const box = pin.getBoundingClientRect();
        return [
          (box.left + box.width / 2 - image.x) / image.width,
          (box.top + box.height / 2 - image.y) / image.height,
        ];
      }),
    photo,
  );
}

test("tap-only corrections and inspection keep upright source locations through rotation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, png(6, 2450, 1602));
  const locations = [
    [0.3, 0.4],
    [0.7, 0.4],
    [0.5, 0.2],
    [0.5, 0.7],
  ] as const;
  for (const [x, y] of locations) await tap(page, x, y);
  await expect(confirm(page)).toBeEnabled();
  await confirm(page).tap();
  await button(page, "Edit points").tap();
  const before = await pinPositions(page);
  await button(page, "Zoom in").tap();
  await expect(status(page)).toContainText("150% zoom");
  for (const [width, height] of [
    [844, 390],
    [1366, 800],
    [320, 680],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(status(page)).toContainText("Four points confirmed");
    const positions = await pinPositions(page);
    expect(positions).toHaveLength(4);
    for (const [i, [x, y]] of locations.entries()) {
      expect(positions[i]?.[0]).toBeCloseTo(x, 1);
      expect(positions[i]?.[1]).toBeCloseTo(y, 1);
      expect(positions[i]?.[0]).toBeCloseTo(before[i]?.[0] ?? -1, 3);
      expect(positions[i]?.[1]).toBeCloseTo(before[i]?.[1] ?? -1, 3);
    }
  }

  await button(page, "Zoom out").tap();
  await button(page, "Chin placed").tap();
  await expect(status(page)).toContainText("Four points confirmed");
  await tap(page, 0.5, 0.1);
  await expect(status(page)).toContainText("chin below");
  await expect(confirm(page)).toBeDisabled();
  await button(page, "Undo").tap();
  await expect(confirm(page)).toBeEnabled();
  await button(page, "Left eye placed").tap();
  await tap(page, 0.8, 0.4);
  await expect(confirm(page)).toBeDisabled();
  await tap(page, 0.32, 0.4);
  await confirm(page).tap();
  await button(page, "Edit points").tap();
  await page.locator("input[type=file]").setInputFiles(png(1, 64, 64, true));
  await expect(page.getByRole("alert")).toContainText("fresh copy");
  await expect(status(page)).toContainText("Four points confirmed");
  await page.getByRole("radio", { name: "Baby" }).tap();
  await expect(button(page, "Back to review")).toBeEnabled();
  await button(page, "Reset points").tap();
  await expect(status(page)).toContainText("Left eye selected, not placed");
  await expect(status(page)).toContainText("0 of 4 placed");
  await button(page, "Undo").tap();
  await expect(confirm(page)).toBeEnabled();
  await page.locator("input[type=file]").setInputFiles(png());
  await expect(status(page)).toContainText("0 of 4 placed");
  await expect(button(page, "Undo")).toBeDisabled();
});

test("explains difficult marks and blocks a square that cannot cover all points", async ({
  page,
}) => {
  await open(page, png(1, 960, 320));
  await page.getByText("Where to mark and how to adjust").click();
  await expect(page.getByText(/middle of each closed eyelid/)).toBeVisible();
  await expect(page.getByText(/beneath hair or headwear/)).toBeVisible();
  await tap(page, 0.2, 0.5);
  await tap(page, 0.8, 0.5);
  await tap(page, 0.5, 0.2);
  await tap(page, 0.5, 0.8);
  await expect(status(page)).toContainText("square can’t fit");
  await expect(confirm(page)).toBeDisabled();
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
});

test("dragging an existing point shows the source under the pointer and commits once", async ({
  page,
}) => {
  await open(page);
  const box = await bounds(board(page));
  const x = box.x + box.width * 0.3;
  const y = box.y + box.height * 0.4;
  await page.mouse.click(x, y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 40, { steps: 4 });
  const loupe = page.locator(".loupe canvas");
  const lens = await bounds(loupe);
  expect(Math.abs(lens.y + lens.height / 2 - (y - 40))).toBeGreaterThan(60);
  const canvas = await loupe.elementHandle();
  expect(
    await loupe.evaluate((node: HTMLCanvasElement) => [
      ...(node.getContext("2d")?.getImageData(56, 56, 1, 1).data ?? []),
    ]),
  ).toEqual([255, 0, 0, 255]);
  await page.mouse.up();
  await expect(loupe).toHaveCount(0);
  expect(await canvas?.evaluate((node) => (node as HTMLCanvasElement).width)).toBe(0);
  await expect(status(page)).toContainText("Left eye selected, placed");
  await expect(status(page)).toContainText("1 of 4 placed");
  expect((await pinPositions(page))[0]?.[1]).toBeLessThan(0.35);
  await button(page, "Undo").click();
  expect((await pinPositions(page))[0]?.[1]).toBeCloseTo(0.4, 2);
});

test("a fine correction stays on the dragged eye when released near its start", async ({
  page,
}) => {
  await open(page);
  const box = await bounds(board(page));
  const x = Math.round(box.x + box.width * 0.3);
  const y = Math.round(box.y + box.height * 0.4);
  await page.mouse.click(x, y);
  await page.mouse.click(box.x + box.width * 0.7, y);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.2);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.7);
  await confirm(page).click();
  await button(page, "Edit points").click();
  await expect(status(page)).toContainText("Chin selected, placed");
  const before = await pinPositions(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y);
  await page.mouse.move(x + 2, y);
  await page.mouse.up();
  await expect(status(page)).toContainText("Left eye selected, placed");
  await expect(confirm(page)).toBeEnabled();
  const after = await pinPositions(page);
  expect(after.slice(1)).toEqual(before.slice(1));
  expect(after[0]?.[0]).toBeCloseTo((before[0]?.[0] ?? -1) + 2 / box.width, 3);
});

test("two fingers zoom without placing on either release, and cancellation discards a drag", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Multi-touch input uses Chromium's browser protocol");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const rect = await bounds(board(page));
  const finger = (id: number, ratio: number) => ({
    id,
    x: rect.x + rect.width * ratio,
    y: rect.y + rect.height / 2,
  });
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    ...touchPoints: ReturnType<typeof finger>[]
  ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", finger(1, 0.35));
  await touch("touchStart", finger(1, 0.35), finger(2, 0.65));
  await touch("touchMove", finger(1, 0.2), finger(2, 0.8));
  await touch("touchEnd", finger(1, 0.2));
  await touch("touchMove", finger(1, 0.15));
  await touch("touchEnd");
  await expect(status(page)).toContainText("200% zoom");
  await expect(status(page)).toContainText("0 of 4 placed");
  await touch("touchStart", finger(3, 0.3));
  await touch("touchMove", finger(3, 0.35));
  await expect(page.locator(".loupe")).toBeVisible();
  await touch("touchCancel");
  await expect(status(page)).toContainText("0 of 4 placed");
  await touch("touchStart", finger(4, 0.3));
  await touch("touchStart", finger(4, 0.3), finger(5, 1.04));
  await touch("touchEnd");
  await expect(status(page)).toContainText("0 of 4 placed");
  await tap(page, 0.25, 0.5);
  await expect(status(page)).toContainText("1 of 4 placed");
  await button(page, "Fit photo").tap();
  expect((await pinPositions(page))[0]?.[0]).toBeCloseTo(0.375, 2);
  await touch("touchStart", finger(6, 0.375));
  await touch("touchMove", finger(6, 0.3));
  await touch("touchMove", finger(6, 0.37));
  await touch("touchEnd");
  await expect(status(page)).toContainText("1 of 4 placed");
  expect((await pinPositions(page))[0]?.[0]).toBeCloseTo(0.37, 2);
});
