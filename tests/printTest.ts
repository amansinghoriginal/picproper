import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";

declare global {
  interface Window {
    printTest: typeof import("./renderFixture");
  }
}

export function installPrintFixture() {
  let script: string;
  test.beforeAll(async () => {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      build: {
        write: false,
        lib: { entry: "tests/renderFixture.ts", name: "printTest", formats: ["iife"] },
      },
    });
    const bundle = Array.isArray(result) ? result[0] : result;
    if (!bundle || !("output" in bundle)) throw new Error("Missing print module");
    script = bundle.output[0].code;
  });

  test.beforeEach(async ({ page }) => {
    await page.addScriptTag({ content: script });
  });
}

export async function alignSquareChart(page: Page) {
  await expect(page.getByRole("button", { name: "Place left eye" })).toBeFocused();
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
  await page.getByRole("button", { name: "Confirm four points" }).click();
}

export function stallDecode(page: Page) {
  return page.evaluateHandle(() => {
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
}
