import { expect, test } from "@playwright/test";
import { ages } from "../src/profiles/usPassportPrint";
import { cases, defects, type Quality } from "./evaluation/cases";
import { measure } from "./evaluation/measure";
import { installPrintFixture } from "./printTest";

installPrintFixture();

test("measure only the final crop on offline calibration and held-out drawings", async ({
  page,
  context,
  browser,
  browserName,
}) => {
  await context.setOffline(true);
  const samples = [...cases()]
    .filter((sample) => sample.quality)
    .map((sample) => ({ ...sample, suggestion: undefined }));
  const times: number[] = [];
  const { counts } = await measure(samples, async (svg) => {
    const result = await page.evaluate(async (svg) => {
      const { crop, renderTile, assessQuality } = window.printTest;
      const image = new Image();
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      await image.decode();
      const source = document.createElement("canvas");
      source.width = 1000;
      source.height = 800;
      const ctx = source.getContext("2d");
      if (!ctx) throw new Error("Missing test surface");
      ctx.fillStyle = "magenta";
      ctx.fillRect(0, 0, source.width, source.height);
      ctx.drawImage(image, 200, 100);
      const original = await createImageBitmap(source);
      const tile = renderTile(original, crop(original));
      original.close();
      const before = tile.data.slice();
      const checks = assessQuality(tile);
      const start = performance.now();
      for (let i = 0; i < 10; i++) assessQuality(tile);
      const ms = (performance.now() - start) / 10;
      if (before.some((value, i) => value !== tile.data[i])) throw new Error("Changed pixels");
      return { checks, ms };
    }, svg);
    times.push(result.ms);
    const quality: Quality = {};
    for (const defect of defects) {
      const check = result.checks[defect];
      if (check.status === "advisory") {
        expect(check.remedy).toContain("Retake");
        quality[defect] = true;
      } else if (check.status === "clear") quality[defect] = false;
    }
    return { quality };
  });

  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(p * times.length) - 1]?.toFixed(2);
  const exceptions = Object.fromEntries(
    Object.entries(counts).filter(([, row]) => row.errors || row.unavailable),
  );
  console.log(
    `${browserName} ${browser.version()} synthetic quality: ${times.length} batches of 10; median ${percentile(0.5)} ms/tile, p95 ${percentile(0.95)} ms/tile`,
    `\n${Object.keys(counts).length} rows; nonzero errors or unavailable:`,
    exceptions,
  );
  for (const age of ages) {
    for (const defect of defects) {
      expect(counts[`calibration ${age} original ${defect} false alarm`]?.total).toBe(1);
      for (const split of ["calibration", "held-out"]) {
        const group = `${split} ${age} variant ${defect}`;
        expect(counts[`${group} miss`]?.total).toBe(1);
        expect(counts[`${group} false alarm`]?.total).toBe(1);
      }
    }
  }
  // Keep the observed failures visible, rather than tuning on the held-out drawings.
  expect(exceptions).toEqual({
    "held-out Adult variant blur miss": expect.objectContaining({ errors: 0, unavailable: 1 }),
    "held-out Child variant blur miss": expect.objectContaining({ errors: 1, unavailable: 0 }),
  });
});

test("low-contrast lids and differing fills are not defects; isolate clipping and uneven light", async ({
  page,
}) => {
  const readings = await page.evaluate(() => {
    const { assessQuality } = window.printTest;
    const context = new OffscreenCanvas(600, 600).getContext("2d");
    if (!context) throw new Error("Missing test surface");
    const portrait = (fill: string) => {
      context.fillStyle = "#f8f2e9";
      context.fillRect(0, 0, 600, 600);
      context.fillStyle = fill;
      context.beginPath();
      context.ellipse(300, 240, 144, 180, 0, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "rgba(0,0,0,.25)";
      context.fillRect(224, 262, 32, 4);
      context.fillRect(344, 262, 32, 4);
    };
    const inspect = () => assessQuality(context.getImageData(0, 0, 600, 600));
    const controls = ["#38231c", "#935d49", "#d6a277", "#ffdfbd"].map((fill) => {
      portrait(fill);
      return inspect();
    });
    context.fillStyle = "#020203";
    context.fillRect(300, 160, 80, 180);
    const crushed = inspect();
    portrait("#935d49");
    context.fillStyle = "rgba(0,0,0,.33)";
    context.fillRect(300, 0, 300, 600);
    const uneven = inspect();
    context.fillStyle = "#213756";
    context.fillRect(520, 100, 80, 100);
    const oneSide = inspect();
    context.fillStyle = "#935d49";
    context.fillRect(200, 230, 70, 60);
    const missing = inspect();
    return { controls, crushed, uneven, oneSide, missing };
  });
  for (const control of readings.controls) {
    for (const check of Object.values(control)) expect(check.status).toBe("clear");
  }
  expect(readings.crushed.clipping.status).toBe("advisory");
  expect(readings.crushed.shadow.status).toBe("advisory");
  expect(readings.uneven.shadow.status).toBe("uncertain");
  expect(readings.uneven.color.status).toBe("uncertain");
  expect(readings.oneSide.pattern.status).toBe("uncertain");
  expect(readings.missing.blur.status).toBe("unavailable");
});

test("missing, blank and invalid tiles never become successful checks", async ({ page }) => {
  const results = await page.evaluate(() => {
    const { assessQuality } = window.printTest;
    const blank = new ImageData(600, 600);
    blank.data.fill(255);
    const invalid = new ImageData(blank.data.slice(), 600, 600);
    invalid.data[0] = 0;
    invalid.data[invalid.data.length - 1] = 254;
    const sheet = new ImageData(1800, 1200);
    sheet.data.fill(255);
    sheet.data[0] = 0;
    return [undefined, blank, invalid, sheet].map(assessQuality);
  });
  for (const result of results) {
    for (const defect of defects) expect(result[defect].status).toBe("unavailable");
  }
});
