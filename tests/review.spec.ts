import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { checkLayout, enlargeText, tab, tabTo } from "./accessibility";
import { png } from "./charts";
import { alignSquareChart, stallDecode } from "./printTest";
import { subpath } from "./privacy";
import { readPrintPng } from "./readPrintPng";

test.use({ hasTouch: true });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tile = (page: Page) => page.getByRole("img", { name: /Square crop/ }).locator("canvas");
const draft = (page: Page) => page.getByRole("img", { name: /Editing preview/ }).locator("canvas");
const decision = (page: Page) => page.getByRole("button", { name: /^Use / });

async function open(page: Page) {
  await page.goto(subpath);
  await expect(button(page, "Choose a photo")).toBeEnabled();
  await page.context().setOffline(true);
}

async function align(page: Page, { size = 1600, eyes = 0.45, crown = 0.2, chin = 0.7 } = {}) {
  await open(page);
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

async function editing(page: Page, ...points: (readonly [number, number])[]) {
  await expect(draft(page)).toBeVisible();
  await expect(tile(page)).toHaveCount(0);
  await expect(decision(page)).toHaveCount(0);
  await expect(button(page, "Preview print sheet")).toHaveCount(0);
  return draft(page).evaluate((canvas: HTMLCanvasElement, points) => {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No editing preview");
    return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  }, points);
}

const gap = [0, 0, 0, 0];
const red = [255, 0, 0, 255];
const green = [0, 255, 0, 255];

async function adjustSquare(page: Page) {
  await open(page);
  await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
  await alignSquareChart(page);
  await expect(tile(page)).toBeVisible();
  await button(page, "Adjust crop").tap();
}

async function adjustChart(page: Page) {
  await align(page);
  await button(page, "Confirm four points").click();
  await button(page, "Adjust crop").click();
  await expect(tile(page)).toBeVisible();
}

async function transformed(page: Page) {
  await adjustChart(page);
  for (const [name, initial] of [
    ["Zoom", "100"],
    ["Rotate", "0"],
  ] as const) {
    const slider = page.getByRole("slider", { name });
    await slider.press("PageUp");
    await expect(slider).not.toHaveValue(initial);
  }
  await expect(tile(page)).toBeVisible();
}

async function bounds(frame: Locator) {
  await frame.scrollIntoViewIfNeeded();
  const box = await frame.boundingBox();
  if (!box) throw new Error("No crop");
  return box;
}

for (const [width, height] of [
  [1440, 1080],
  [768, 1024],
] as const) {
  test(`horizontal drag keeps the crop and controls anchored at ${width} × ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await adjustSquare(page);
    if (width === 768) await page.evaluate(() => window.scrollBy(0, 60));
    const frame = page.locator(".crop-frame");
    const box = await bounds(frame);
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    const vertical = page.getByRole("slider", { name: "Vertical" });
    const control = await vertical.boundingBox();
    const anchored = async () => {
      expect(await frame.boundingBox()).toEqual(box);
      expect(await vertical.boundingBox()).toEqual(control);
      await expect(vertical).toHaveValue("0");
    };
    const gate = await stallDecode(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 24, y);
    // The chart's four colors meet under the pointer, even with an uncovered edge.
    const split = 300 + Number(await page.getByRole("slider", { name: "Horizontal" }).inputValue());
    expect(Math.abs(((split - 300) * box.width) / 600 - 24)).toBeLessThanOrEqual(1.5);
    expect(await editing(page, [split - 1, 299], [split, 299], [split - 1, 300])).toEqual([
      red,
      green,
      [0, 0, 255, 255],
    ]);
    await anchored();
    await page.mouse.move(x, y);
    await page.mouse.up();
    expect(await editing(page, [299, 299], [300, 299])).toEqual([red, green]);
    await anchored();
    await gate.evaluate((probe) => probe.release());
    await expect(tile(page)).toBeVisible();
    await anchored();
  });
}

async function saveIndividual(page: Page) {
  await decision(page).click();
  await page.getByRole("radio", { name: "Individual" }).check();
  const download = page.waitForEvent("download");
  await button(page, "Save PNG").click();
  return readPrintPng(await readFile(await (await download).path()), 600, 600);
}

test("drag past an edge and back, checking only the release against a nudged PNG", async ({
  page,
}) => {
  await transformed(page);
  await button(page, "Move right").click();
  await button(page, "Move down").click();
  const expected = await saveIndividual(page);
  await button(page, "Back to review").click();
  await button(page, "Adjust crop").click();
  await page.locator(".crop-frame").click();
  await button(page, "Hide guides").click();
  await expect(page.getByText(/Crop selected/)).toBeVisible();
  const box = await bounds(page.locator(".crop-frame"));
  const x = Math.round(box.x + box.width * 0.8);
  const y = Math.round(box.y + box.height / 2);
  const gate = await stallDecode(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Math.round(box.width * 0.35), y + Math.round(box.height * 0.05), {
    steps: 10,
  });
  await expect(page.getByRole("slider", { name: "Horizontal" })).toHaveValue("213");
  await expect(page.getByRole("slider", { name: "Vertical" })).toHaveValue("33");
  expect(await editing(page, [0, 300])).toEqual([gap]);
  await page.mouse.move(x, y, { steps: 8 });
  await expect(page.getByRole("slider", { name: "Horizontal" })).toHaveValue("3");
  await expect(page.getByRole("slider", { name: "Vertical" })).toHaveValue("3");
  await editing(page);
  expect(await gate.evaluate((probe) => probe.width())).toBeUndefined();
  await page.mouse.up();
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(1600);
  await gate.evaluate((probe) => probe.release());
  await expect(decision(page)).toBeEnabled();
  await expect(page.getByText(/Crop selected/)).toHaveCount(0);
  expect((await saveIndividual(page)).equals(expected)).toBe(true);
});

async function touchInput(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    ...touchPoints: { id: number; x: number; y: number }[]
  ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  return { cdp, touch };
}

for (const deviceScaleFactor of [1, 3]) {
  test.describe(`bottom mat edge at ${deviceScaleFactor}× density`, () => {
    test.use({ deviceScaleFactor, viewport: { width: 390, height: 740 } });
    test("a broad touch pans instead of hitting the toolbar or scrolling", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "Touch radius uses Chromium's browser protocol");
      await adjustChart(page);
      const { touch } = await touchInput(page);
      const mat = await bounds(page.locator(".mat"));
      const top = await page.evaluate(() => window.scrollY);
      const vertical = page.getByRole("slider", { name: "Vertical" });
      for (const [fraction, inset, dy, value] of [
        [0.25, 4, -19, "-36"],
        [0.75, 1, 19, "0"],
      ] as const) {
        const contact = {
          id: 1,
          x: mat.x + mat.width * fraction,
          y: mat.y + mat.height - inset,
          radiusX: 16,
          radiusY: 16,
        };
        await touch("touchStart", contact);
        await touch("touchMove", { ...contact, y: contact.y + dy });
        await touch("touchEnd");
        await expect(vertical).toHaveValue(value);
        expect(await page.evaluate(() => window.scrollY)).toBe(top);
      }
      // The sliders update immediately; inspection needs the checked original.
      await expect(tile(page)).toBeVisible();
      const edge = { position: { x: 22, y: 1 } };
      await button(page, "View full size").tap(edge);
      await expect(button(page, "Back to crop")).toBeVisible();
      await button(page, "Back to crop").tap(edge);
      await expect(button(page, "View full size")).toBeVisible();
      await button(page, "Adjust crop").tap(edge);
      await expect(vertical).toHaveCount(0);
    });
  });
}

test("losing capture, resizing and leaving Review settle only the last visible pan", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await adjustChart(page);
  const mat = page.locator(".mat");
  const horizontal = page.getByRole("slider", { name: "Horizontal" });
  for (const [interrupt, expected] of [
    ["capture", 12],
    ["resize", 24],
    ["leave", 36],
  ] as const) {
    const box = await bounds(mat);
    const frame = await bounds(page.locator(".crop-frame"));
    const x = Math.round(box.x + 4);
    const y = Math.round(box.y + box.height / 2);
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (interrupt === "capture") {
      await mat.evaluate((node: HTMLElement) => {
        node.addEventListener(
          "pointermove",
          (event) => node.releasePointerCapture(event.pointerId),
          { once: true },
        );
      });
    }
    await page.mouse.move(x + Math.round(frame.width * 0.02), y);
    await expect(horizontal).toHaveValue(String(expected));
    if (interrupt === "resize") {
      await page.setViewportSize({ width: 420, height: 760 });
      await expect(tile(page)).toBeVisible();
    }
    if (interrupt === "leave") await button(page, "Edit points").press("Enter");
    await page.mouse.move(x + 50, y);
    await page.mouse.up();
    if (interrupt === "leave") {
      await button(page, "Back to review").click();
      await button(page, "Adjust crop").click();
    }
    await expect(tile(page)).toBeVisible();
    await expect(horizontal).toHaveValue(String(expected));
  }
});

for (const [width, height] of [
  [390, 740],
  [1280, 800],
] as const) {
  test(`pan and pinch from the mat into a checked print at ${width} × ${height}`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "Multi-touch input uses Chromium's browser protocol");
    await page.setViewportSize({ width, height });
    const rotated = width === 1280;
    if (rotated) await transformed(page);
    else await adjustChart(page);
    const { touch } = await touchInput(page);
    const mat = await bounds(page.locator(".mat"));
    const box = await bounds(page.locator(".crop-frame"));
    const band = page.locator(".guides rect");
    const target = await bounds(band);
    const slider = (name: string) => page.getByRole("slider", { name });
    const check = async (x: number, y: number, zoom: number) => {
      await expect(slider("Horizontal")).toHaveValue(String(x));
      await expect(slider("Vertical")).toHaveValue(String(y));
      await expect(slider("Zoom")).toHaveValue(String(zoom));
      await expect(slider("Rotate")).toHaveValue(rotated ? "9" : "0");
    };
    const left = { id: 1, x: mat.x + 4, y: box.y + box.height * 0.45 };
    const right = { id: 2, x: mat.x + mat.width - 4, y: left.y };
    expect(left.x).toBeLessThan(box.x);
    expect(right.x).toBeGreaterThan(box.x + box.width);
    const gate = await stallDecode(page);
    await touch("touchStart", { ...left, y: left.y - box.height * 0.05 });
    await touch("touchMove", left);
    await check(0, 30, rotated ? 120 : 100);
    await touch("touchStart", left, right);
    await check(0, 30, rotated ? 120 : 100);
    const span = right.x - left.x;
    await touch(
      "touchMove",
      { ...left, x: left.x + span * 0.4 },
      { ...right, x: right.x - span * 0.4 },
    );
    await expect(slider("Zoom")).toHaveValue("50");
    expect(await editing(page, [0, 0])).toEqual([gap]);
    await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
    expect(await band.boundingBox()).toEqual(target);

    // The midpoint is 30 tile pixels above center and 60 above the translated photo center.
    const a = { ...left, x: left.x + span * 0.05 };
    const b = { ...right, x: right.x - span * 0.05 };
    const zoom = rotated ? 108 : 90;
    await touch("touchMove", a, b);
    await check(0, 24, zoom);
    await touch("touchEnd", a);
    await check(0, 24, zoom);
    await touch("touchMove", { ...b, x: b.x - box.width * 0.02 });
    await check(-12, 24, zoom);
    await editing(page);
    expect(await gate.evaluate((probe) => probe.width())).toBeUndefined();
    await touch("touchEnd");
    await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(1600);
    await editing(page);
    expect(await band.boundingBox()).toEqual(target);
    await gate.evaluate((probe) => probe.release());
    await expect(tile(page)).toBeVisible();
    expect(await band.boundingBox()).toEqual(target);
    const print = await saveIndividual(page);

    await button(page, "Back to review").click();
    await button(page, "Adjust crop").click();
    await page.locator(".mat").tap({ position: { x: 4, y: 75 } });
    await expect(page.getByText(/Crop selected/)).toBeVisible();
    await button(page, "Reset framing").click();
    if (rotated) await slider("Rotate").press("PageUp");
    for (const [name, steps] of [
      ["Horizontal", -4],
      ["Vertical", 8],
      ["Zoom", zoom - 100],
    ] as const) {
      for (let i = 0; i < Math.abs(steps); i++)
        await slider(name).press(steps < 0 ? "ArrowLeft" : "ArrowRight");
    }
    await check(-12, 24, zoom);
    expect((await saveIndividual(page)).equals(print)).toBe(true);
  });
}

test("phone dragging handles cancellation, a second finger, pen release outside and reset", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch and pen input use Chromium's browser protocol");
  await page.setViewportSize({ width: 390, height: 844 });
  await transformed(page);
  const box = await bounds(page.locator(".crop-frame"));
  const { cdp, touch } = await touchInput(page);
  const finger = (ratio: number, id = 1) => ({
    id,
    x: box.x + box.width * ratio,
    y: box.y + box.height / 2,
  });
  const horizontal = page.getByRole("slider", { name: "Horizontal" });
  await touch("touchStart", finger(0.4));
  await touch("touchMove", finger(0.7));
  await expect(horizontal).toHaveValue("180");
  await touch("touchCancel");
  expect(await editing(page, [0, 300])).toEqual([gap]);
  await touch("touchStart", finger(0.7));
  await touch("touchMove", finger(0.4));
  await touch("touchStart", finger(0.4), finger(0.8, 2));
  await touch("touchMove", finger(0.2), finger(0.9, 2));
  await expect(horizontal).toHaveValue("-75");
  await expect(page.getByRole("slider", { name: "Zoom" })).toHaveValue("210");
  await touch("touchMove", finger(0.05), finger(0.95, 2));
  await expect(horizontal).toHaveValue("-126");
  await expect(page.getByRole("slider", { name: "Zoom" })).toHaveValue("250");
  await touch("touchMove", finger(0.4), finger(0.8, 2));
  await touch("touchEnd", finger(0.8, 2));
  await touch("touchEnd");
  await expect(horizontal).toHaveValue("0");
  await expect(tile(page)).toBeVisible();
  const pen = (type: "mousePressed" | "mouseMoved" | "mouseReleased", ratio: number) =>
    cdp.send("Input.dispatchMouseEvent", {
      type,
      pointerType: "pen",
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      x: finger(ratio).x,
      y: finger(ratio).y,
    });
  await pen("mousePressed", 0.75);
  await pen("mouseMoved", 1.05);
  await pen("mouseReleased", 1.05);
  await expect(horizontal).toHaveValue("180");
  await button(page, "Reset framing").tap();
  await expect(horizontal).toHaveValue("0");
  await expect(tile(page)).toBeVisible();
  await button(page, "View full size").tap();
  const view = page.getByRole("region", { name: "Full-size preview" });
  const region = await bounds(view);
  const center = { id: 1, x: region.x + region.width / 2, y: region.y + region.height / 2 };
  const top = await view.evaluate((node) => node.scrollTop);
  await touch("touchStart", center);
  await touch("touchMove", { ...center, y: center.y - 75 });
  await touch("touchEnd");
  await expect.poll(() => view.evaluate((node) => node.scrollTop)).toBeGreaterThan(top);
  await expect(page.getByRole("slider", { name: "Vertical" })).toHaveValue("0");
  await button(page, "Back to crop").tap();
  const mat = await bounds(page.locator(".mat"));
  const outside = { id: 1, x: mat.x - 6, y: mat.y + mat.height / 2 };
  const scroll = () => page.evaluate(() => window.scrollY);
  const before = await scroll();
  await touch("touchStart", outside);
  await touch("touchMove", { ...outside, y: outside.y - 90 });
  await touch("touchEnd");
  await expect.poll(scroll).toBeGreaterThan(before);
  await expect(page.getByRole("slider", { name: "Vertical" })).toHaveValue("0");
});

for (const [width, height] of [
  [390, 844],
  [375, 812],
  [320, 480],
  [768, 620],
  [1280, 720],
  [1440, 1080],
] as const) {
  test(`the same tap fits the approved crop again at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
    await alignSquareChart(page);
    await button(page, "Use this photo").tap();
    await button(page, "Back to review").tap();
    const toggle = button(page, "View full size");
    if (width === 320) {
      await enlargeText(page);
      await button(page, "Adjust crop").tap();
      await expect(page.locator(".guides")).toBeVisible();
    }
    if (width === 768 || width === 1280) {
      await button(page, "Adjust crop").tap();
      await page.evaluate(() => window.scrollBy(0, 180));
    }
    if (width === 320 || width === 375) {
      await toggle.evaluate((node) => node.scrollIntoView({ block: "start" }));
    }
    const box = await bounds(toggle);
    const fitted = await tile(page).boundingBox();
    const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tap();
    const back = button(page, "Back to crop");
    const view = page.getByRole("region", { name: "Full-size preview" });
    await expect(view).toBeVisible();
    if (width !== 1440) {
      const pan = button(page, "Pan right");
      await expect(pan).toBeEnabled();
      await expect(pan).toBeInViewport({ ratio: 1 });
      const before = await view.evaluate((node) => node.scrollLeft);
      await pan.tap();
      await expect.poll(() => view.evaluate((node) => node.scrollLeft)).toBeGreaterThan(before);
    }
    await checkLayout(page);
    expect(await back.boundingBox()).toEqual(box);
    await tap();
    await expect(toggle).toBeVisible();
    await expect(page.getByRole("button", { name: "Pan right" })).toHaveCount(0);
    const crop = page.getByRole("region", { name: "Crop preview" });
    expect(await crop.evaluate((node) => [node.scrollLeft, node.scrollTop])).toEqual([0, 0]);
    expect(await tile(page).boundingBox()).toEqual(fitted);
    await expect(button(page, "Preview print sheet")).toBeEnabled();
  });
}

test("two inspection cycles keep a partly scrolled crop anchored after panning", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await adjustSquare(page);
  await page.evaluate(() => window.scrollTo(0, 310));
  const toggle = button(page, "View full size");
  const box = await bounds(toggle);
  const fitted = await tile(page).boundingBox();
  expect(fitted?.y).toBeLessThan(0);
  const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const back = button(page, "Back to crop");
  for (const pan of [false, true]) {
    await tap();
    await expect(back).toBeVisible();
    if (pan) {
      const view = page.getByRole("region", { name: "Full-size preview" });
      const top = await view.evaluate((node) => node.scrollTop);
      await button(page, "Pan down").tap();
      await expect.poll(() => view.evaluate((node) => node.scrollTop)).toBeGreaterThan(top);
    }
    expect(await back.boundingBox()).toEqual(box);
    await tap();
    await expect(toggle).toBeVisible();
    // Wait for browser scroll anchoring after the inner viewport returns to fit.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(310);
    expect(await toggle.boundingBox()).toEqual(box);
    expect(await tile(page).boundingBox()).toEqual(fitted);
  }
});

test("inspection identifies blocked and pending drafts until output pixels return", async ({
  page,
}) => {
  await open(page);
  await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
  await alignSquareChart(page);
  await button(page, "View full size").tap();
  await button(page, "Adjust crop").tap();
  const back = button(page, "Back to crop");
  const view = page.getByRole("region", { name: "Full-size preview" });
  const description = async (message: RegExp) => {
    await expect(page.locator("#inspection-note")).toBeVisible();
    await expect(page.locator("#inspection-note")).toContainText(message);
    await expect(back).toBeEnabled();
    await expect(back).toHaveAccessibleDescription(message);
    await expect(view).toHaveAccessibleDescription(message);
  };
  const output = /^Preview of the 600 × 600 output pixels/;
  const preview = /^Editing preview only\. Not ready to print\./;
  await description(output);
  await button(page, "Move right").tap();
  await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
  await editing(page);
  await description(preview);
  const gate = await stallDecode(page);
  await button(page, "Reset framing").tap();
  await expect(page.getByText("Preparing crop…")).toBeVisible();
  await description(preview);
  await gate.evaluate((probe) => probe.release());
  await expect(tile(page)).toBeVisible();
  await description(output);
  await back.tap();
  await expect(button(page, "Use this photo")).toBeEnabled();
});

for (const [width, height] of [
  [390, 844],
  [320, 640],
] as const) {
  test(`repeated taps at the same spot keep moving down at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await adjustSquare(page);
    const down = button(page, "Move down");
    await down.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const box = await down.boundingBox();
    if (!box) throw new Error("Missing nudge");
    const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tap();
    await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
    await tap();
    await expect(page.getByRole("slider", { name: "Vertical" })).toHaveValue("6");
    await expect(page.getByRole("slider", { name: "Horizontal" })).toHaveValue("0");
    expect(await down.boundingBox()).toEqual(box);
  });
}

test("enlarged keyboard focus stays in view across blocked, pending and ready framing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await adjustSquare(page);
  await enlargeText(page);
  await button(page, "Hide guides").tap();
  const horizontal = page.getByRole("slider", { name: "Horizontal" });
  await tabTo(page, horizontal);
  const visible = async () => {
    await expect(horizontal).toBeFocused();
    await expect(horizontal).toBeInViewport({ ratio: 1 });
  };
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
  await visible();
  const gate = await stallDecode(page);
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Preparing crop…")).toBeVisible();
  await visible();
  await gate.evaluate((probe) => probe.release());
  await expect(tile(page)).toBeVisible();
  await visible();
});

test("edge-to-edge phone crop stays live through nudges and reversals; only original pixels print", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
  await alignSquareChart(page);
  await button(page, "Use this photo").tap();
  await button(page, "Back to review").tap();
  await button(page, "Adjust crop").tap();
  for (const [edit, reverse, exposed] of [
    ["Move right", "Move left", [1, 100]],
    ["Move down", "Move up", [100, 1]],
    ["Zoom out", "Zoom in", [598, 100]],
    ["Rotate right", "Rotate left", [599, 0]],
  ] as const) {
    await button(page, edit).tap();
    await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
    expect(await editing(page, exposed, [100, 100], [500, 100])).toEqual([gap, red, green]);
    await expect(draft(page)).toHaveCSS("background-image", /repeating-linear-gradient/);
    await button(page, reverse).tap();
    await expect(button(page, "Use this photo")).toBeEnabled();
    await expect(draft(page)).toHaveCount(0);
  }
  await button(page, "Move left").tap();
  const gate = await stallDecode(page);
  await button(page, "Reset framing").tap();
  await expect(page.getByText("Preparing crop…")).toBeVisible();
  expect(await editing(page, [0, 0], [599, 0])).toEqual([red, green]);
  // Deliberately damage the draft while the print render is blocked.
  await draft(page).evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext("2d")?.fillRect(0, 0, 600, 600);
  });
  await gate.evaluate((probe) => probe.release());
  await button(page, "Use this photo").tap();
  await page.getByRole("radio", { name: "Individual" }).check();
  const download = page.waitForEvent("download");
  await button(page, "Save PNG").tap();
  const rgb = readPrintPng(await readFile(await (await download).path()), 600, 600);
  const block = (color: string) => Buffer.alloc(900, Buffer.from(color, "hex"));
  const top = Buffer.concat([block("ff0000"), block("00ff00")]);
  const bottom = Buffer.concat([block("0000ff"), block("ffff00")]);
  const expected = Buffer.concat([Buffer.alloc(300 * 1800, top), Buffer.alloc(300 * 1800, bottom)]);
  expect(rgb.equals(expected)).toBe(true);
});

test("roomy crop follows the position slider while an obsolete original is decoding", async ({
  page,
}) => {
  await align(page, { size: 800, eyes: 0.425, crown: 0.2, chin: 0.65 });
  await button(page, "Confirm four points").click();
  await expect(tile(page)).toBeVisible();
  await button(page, "Adjust crop").click();
  const gate = await stallDecode(page);
  await button(page, "Move right").click();
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(800);
  await expect(page.getByText("Preparing crop…")).toBeVisible();
  expect(await editing(page, [0, 100], [599, 100])).toEqual([red, green]);
  const horizontal = page.getByRole("slider", { name: "Horizontal" });
  await horizontal.press("End");
  expect(await editing(page, [0, 100], [350, 100])).toEqual([gap, red]);
  await horizontal.press("Home");
  await gate.evaluate((probe) => probe.release());
  await expect.poll(() => gate.evaluate((probe) => probe.width())).toBe(0);
  expect(await editing(page, [250, 100], [599, 100])).toEqual([green, gap]);
  await expect(horizontal).toBeFocused();
  await button(page, "Reset framing").click();
  for (const edit of ["Move right", "Move down", "Zoom out", "Rotate left"]) {
    await button(page, edit).click();
    await expect(tile(page)).toBeVisible();
    await expect(decision(page)).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
});

test("the offline demo uses the same editing preview and reset", async ({ page }) => {
  await open(page);
  await button(page, "Try 3 samples").tap();
  await button(page, "Continue with photo 1").tap();
  await alignSquareChart(page);
  await expect(tile(page)).toBeVisible();
  await button(page, "Adjust crop").tap();
  await button(page, "Move right").tap();
  const [edge, center] = await editing(page, [1, 300], [300, 300]);
  expect(edge).toEqual(gap);
  expect(center?.[3]).toBe(255);
  await button(page, "Reset framing").tap();
  await expect(button(page, "Use this photo")).toBeEnabled();
});

test("transparent source pixels remain visible as gaps and block even a warning override", async ({
  page,
}) => {
  await open(page);
  const bytes = await page.evaluate(async () => {
    const source = new OffscreenCanvas(600, 600);
    const context = source.getContext("2d");
    if (!context) throw new Error("Missing canvas");
    context.fillStyle = "red";
    context.fillRect(0, 0, 600, 600);
    context.clearRect(0, 0, 12, 12);
    return [...new Uint8Array(await (await source.convertToBlob()).arrayBuffer())];
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "chart.png",
    mimeType: "image/png",
    buffer: Buffer.from(bytes),
  });
  await alignSquareChart(page);
  await expect(page.getByRole("alert")).toContainText("transparent");
  expect(await editing(page, [1, 1], [300, 300])).toEqual([gap, red]);
  await button(page, "Adjust crop").click();
  const zoom = page.getByRole("slider", { name: "Zoom" });
  await zoom.press("ArrowRight");
  await expect(page.getByRole("alert")).toContainText("transparent");
  expect(await editing(page, [1, 1], [300, 300])).toEqual([gap, red]);
  for (let i = 0; i < 5; i++) await zoom.press("ArrowRight");
  await expect(button(page, "Use anyway")).toBeEnabled();
  await expect(tile(page)).toBeVisible();
});

test("review shows original pixels, optional checks and a keyboard-scrollable preview", async ({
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
  await tabTo(page, button(page, "View full size"));
  await page.keyboard.press("Enter");
  const back = button(page, "Back to crop");
  await expect(back).toBeFocused();
  await expect(back).toHaveAccessibleDescription(
    /600 × 600 output pixels, not the physical print size/,
  );
  const view = page.getByRole("region", { name: "Full-size preview" });
  await expect(tile(page)).toHaveCSS("width", "600px");
  await tab(page, true);
  await expect(view).toBeFocused();
  expect(await view.evaluate((node) => node.scrollLeft > 0 && node.scrollTop > 0)).toBe(true);
  const top = await view.evaluate((node) => node.scrollTop);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => view.evaluate((node) => node.scrollTop)).toBeGreaterThan(top);
  await tab(page);
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "View full size")).toBeFocused();
  await button(page, "View full size").tap();
  await button(page, "Adjust crop").tap();
  await expect(page.getByRole("group", { name: "Adjust crop" })).toBeVisible();
  await expect(page.locator(".guides .green")).toBeVisible();
  await button(page, "Hide guides").tap();
  await expect(page.locator(".guides")).toHaveCount(0);
  await back.tap();
  for (const width of [320, 761, 1366]) {
    await page.setViewportSize({ width, height: 720 });
    await checkLayout(page);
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
  await button(page, "Adjust crop").click();
  await expect(page.getByText("Eye band: Out of range")).toBeVisible();
  await expect(page.locator(".guides .amber")).toBeVisible();
  await button(page, "Move right").click();
  await expect(page.getByText(/Crop selected/)).toHaveCount(0);
  await expect(page.getByText("3.0 px right")).toBeVisible();
  await button(page, "Rotate left").click();
  await expect(page.getByText("-0.5°", { exact: true }).last()).toBeVisible();
  await button(page, "Use this photo").click();
  await button(page, "Back to review").click();
  await button(page, "Adjust crop").click();
  const zoom = page.getByRole("slider", { name: /Zoom/ });
  await zoom.press("Home");
  await expect(page.getByRole("alert")).toContainText("doesn’t fill the square");
  expect(await editing(page, [0, 0], [250, 200])).toEqual([gap, red]);
  await zoom.press("End");
  await expect(page.getByRole("alert")).toContainText("marked point is outside");
  expect(await editing(page, [0, 0], [599, 0])).toEqual([red, green]);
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
