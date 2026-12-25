import { expect, type Page, test } from "@playwright/test";
import { build } from "vite";
import { marker } from "./charts";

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

export async function markSquareChart(page: Page) {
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
}

export async function alignSquareChart(page: Page) {
  await markSquareChart(page);
  await page.getByRole("button", { name: "Confirm four points" }).click();
}

// Trace the actual bitmap drawn to the visible canvas back to its Blob, not just the link.
export async function tracePreview(page: Page) {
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
      if (!displayed) throw new Error("Missing preview bytes");
      return { type: displayed.type, bytes: [...new Uint8Array(await displayed.arrayBuffer())] };
    };
  });
  return async (type: string) => {
    const result = await preview.evaluate((read) => read());
    expect(result.type).toBe(type);
    return Buffer.from(result.bytes);
  };
}

export function stallDecode(page: Page, fail = false) {
  const error = fail ? marker : undefined;
  return page.evaluateHandle((failure) => {
    let release = () => {};
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    let image: ImageBitmap | undefined;
    let type: string | undefined;
    const decode = window.createImageBitmap;
    window.createImageBitmap = new Proxy(decode, {
      async apply(target, receiver, args) {
        window.createImageBitmap = decode;
        if (args[0] instanceof Blob) type = args[0].type;
        image = await Reflect.apply(target, receiver, args);
        await resume;
        if (failure) {
          image?.close();
          throw new DOMException(failure, "InvalidStateError");
        }
        return image;
      },
    });
    return {
      release,
      width: () => image?.width,
      decoded: () => image && { type, width: image.width, height: image.height },
    };
  }, error);
}
