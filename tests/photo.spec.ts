import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { interlacedPng, jpegChart, marker, png } from "./charts";

const root = "http://127.0.0.1:4173/";

test("selection waits for local startup and the stricter editing policy", async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/mark-*.svg", async (route) => {
    await gate;
    await route.continue();
  });
  const response = await page.goto(root, { waitUntil: "domcontentloaded" });
  expect(response?.headers()["content-security-policy"]).toBeUndefined();
  const choose = page.getByRole("button", { name: "Choose a photo" });
  await expect(choose).toBeDisabled();
  await expect(page.locator("input[type=file]")).toBeDisabled();
  await page.locator("input[type=file]").setInputFiles([png(), png(6)]);
  await expect(page.locator("input[type=file]")).toHaveValue("");
  await expect(page.getByRole("heading", { name: "Your photos" })).toHaveCount(0);
  // Only the offline worker path is allowed during startup. Before selection,
  // all new workers and even local images must be blocked.
  const blocked = (probe: "connection" | "image" | "worker" | "blob") =>
    page.evaluate(
      (kind) =>
        new Promise<string>((resolve) => {
          document.addEventListener(
            "securitypolicyviolation",
            (event) => resolve(event.effectiveDirective),
            { once: true },
          );
          if (kind === "connection") void fetch("./not-a-startup-connection").catch(() => {});
          else if (kind === "image") new Image().src = "./not-a-startup-image";
          else {
            const blob = URL.createObjectURL(new Blob([""], { type: "text/javascript" }));
            try {
              new Worker(kind === "worker" ? "./not-a-startup-worker.js" : blob);
            } catch {
              // Some engines throw immediately as well as reporting the violation.
            } finally {
              URL.revokeObjectURL(blob);
            }
          }
        }),
      probe,
    );
  expect(await blocked("connection")).toBe("connect-src");
  expect(await blocked("worker")).toBe("worker-src");
  release();
  await expect(choose).toBeEnabled();
  expect(await blocked("worker")).toBe("worker-src");
  expect(await blocked("image")).toBe("img-src");
  expect(await blocked("blob")).toBe("worker-src");
});

test("JPEG and PNG previews honor all eight orientations exactly once", async ({ page }) => {
  await page.goto(root);
  const jpeg = await jpegChart(page);
  const input = page.locator("input[type=file]");
  await expect(input).toBeEnabled();
  const expected = ["RGBY", "GRYB", "YBGR", "BYRG", "RBGY", "BRYG", "YGBR", "GYRB"];
  const latePng = (orientation: number) => png(orientation, 96, 64, false, true);
  for (const chart of [jpeg, png, latePng]) {
    for (const [index, corners] of expected.entries()) {
      await input.setInputFiles(chart(index + 1));
      await expect(page.getByText("Photo ready")).toBeVisible();
      const pixels = await page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
        const { width, height } = canvas;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("No preview");
        function color(x: number, y: number) {
          const data = context?.getImageData(x, y, 1, 1).data;
          if (!data) return "?";
          if (Number(data[0]) > 200) return Number(data[1]) > 200 ? "Y" : "R";
          return Number(data[1]) > 200 ? "G" : Number(data[2]) > 200 ? "B" : "?";
        }
        return [
          width,
          height,
          color(8, 8) + color(width - 8, 8) + color(8, height - 8) + color(width - 8, height - 8),
        ];
      });
      expect(pixels, `${chart.name} orientation ${index + 1}`).toEqual(
        index < 4 ? [96, 64, corners] : [64, 96, corners],
      );
    }
  }
});

test("failed or cancelled replacement preserves the photo, then reset releases it", async ({
  page,
}) => {
  await page.goto(root);
  await page.getByRole("radio", { name: "Baby" }).check();
  const choose = page.getByRole("button", { name: "Choose a photo" });
  await expect(choose).toBeEnabled();
  const chooser = page.waitForEvent("filechooser");
  await choose.focus();
  await expect(choose).toBeFocused();
  await choose.press("Enter");
  const dialog = await chooser;
  expect(dialog.isMultiple()).toBe(true);
  const file = png(6, 2560, 1600);
  await dialog.setFiles({ ...file, mimeType: "application/octet-stream", name: "chart" });
  await expect(page.getByRole("img", { name: "Selected photo" })).toBeVisible();
  const canvas = await page.waitForSelector("canvas");
  expect(await canvas.evaluate((node) => [node.width, node.height])).toEqual([800, 1280]);
  const input = page.locator("input[type=file]");
  await expect(input).toHaveJSProperty("multiple", false);
  await expect(input).toHaveValue("");
  await input.setInputFiles([]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  for (const [buffer, message] of [
    [Buffer.from("RIFFxxxxWEBP"), "convert a copy"],
    [Buffer.from("ffd8ffe10050", "hex"), "fresh copy"],
    [Buffer.from("ffd8ffc00008080020200101", "hex"), "too large"],
    [png(1, 8194, 2, true).buffer, "too large"],
    [png(1, 6000, 5000, true).buffer, "too large"],
    [png(1, 96, 64, true).buffer, "fresh copy"],
  ] as const) {
    await input.setInputFiles({ ...file, buffer });
    await expect(page.getByRole("alert")).toContainText(message);
    expect(await canvas.evaluate((node) => node.isConnected && node.width === 800)).toBe(true);
    await expect(page.getByRole("radio", { name: "Baby" })).toBeChecked();
    await expect(page.locator("body")).not.toContainText(marker);
  }
  for (const width of [320, 760, 761, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
  await page.getByRole("button", { name: /Remove photo/ }).click();
  expect(await canvas.evaluate((node) => [node.isConnected, node.width, node.height])).toEqual([
    false,
    0,
    0,
  ]);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
  await expect(choose).toBeFocused();
  await input.setInputFiles(file);
  await expect(page.getByText("Photo ready")).toBeVisible();
  await input.setInputFiles({ ...file, buffer: interlacedPng() });
  await expect(page.locator("canvas")).toHaveAttribute("width", "3");
  await page.reload();
  await expect(choose).toBeEnabled();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(input).toHaveValue("");
});
