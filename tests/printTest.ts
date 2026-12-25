import { test } from "@playwright/test";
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
