import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { png } from "./charts";
import { installPrintFixture } from "./printTest";

installPrintFixture();

test("the upright tile and every sheet pixel match the chart and print dimensions", async ({
  page,
}) => {
  const result = await page.evaluate(
    async ({ bytes, svg }) => {
      const { PhotoSession, crop, renderTile, renderSheet, sheetRegion } = window.printTest;
      const session = new PhotoSession();
      await session.select(new Blob([new Uint8Array(bytes)]));
      const photo = session.snapshot().photo;
      if (!photo) throw new Error("No chart");
      const tile = await session.withOriginal(photo, (image) => renderTile(image, crop(photo)));
      if (!tile) throw new Error("Missing tile");
      const sheet = renderSheet(tile);

      // Use the project SVG as the reference and rasterize the exact caption with this engine's font.
      const mark = new Image();
      mark.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      await mark.decode();
      const reference = new OffscreenCanvas(1800, 1200).getContext("2d", {
        willReadFrequently: true,
      });
      if (!reference) throw new Error("Missing comparison");
      reference.fillStyle = "white";
      reference.fillRect(0, 0, 1800, 1200);
      reference.drawImage(mark, 1624, 96, 80, 80);
      reference.fillStyle = "#18223c";
      reference.font = "500 40px system-ui, sans-serif";
      reference.textAlign = "center";
      reference.fillText("Check: 1 inch (25.4 mm)", 900, 1098, 600);
      const margins = reference.getImageData(0, 0, 1800, 1200).data;

      // The input's EXIF 6 rotates the four quadrants clockwise.
      const blue = [0, 0, 255];
      const red = [255, 0, 0];
      const yellow = [255, 255, 0];
      const green = [0, 255, 0];
      function chart(x: number, y: number) {
        if (y < 300) return x < 300 ? blue : red;
        return x < 300 ? yellow : green;
      }
      const black = [0, 0, 0];
      const white = [255, 255, 255];
      let iconError = 0;
      function layout(x: number, y: number) {
        const region = sheetRegion(x, y);
        if (region === "photo") return chart((x % 900) - 150, y - 300);
        if (region === "black") return black;
        if (region === "white") return white;
        const i = (y * 1800 + x) * 4;
        return margins.subarray(i, i + 3);
      }
      function check({ width, height, data }: ImageData, expected: typeof layout) {
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const color = expected(x, y);
            const i = (y * width + x) * 4;
            if (
              data[i] !== color[0] ||
              data[i + 1] !== color[1] ||
              data[i + 2] !== color[2] ||
              data[i + 3] !== 255
            ) {
              // SVG and canvas can antialias the same paths slightly differently.
              if (sheetRegion(x, y) === "icon" && data[i + 3] === 255) {
                for (let c = 0; c < 3; c++)
                  iconError += Math.abs(Number(data[i + c]) - Number(color[c]));
                continue;
              }
              return { x, y, color, actual: [...data.slice(i, i + 4)] };
            }
          }
        }
        return [width, height, data.BYTES_PER_ELEMENT];
      }
      return { tile: check(tile, chart), sheet: check(sheet, layout), iconError };
    },
    {
      bytes: [...png(6, 600, 600).buffer],
      svg: (await readFile("src/ui/mark.svg", "utf8")).replace(
        "<svg ",
        '<svg width="80" height="80" ',
      ),
    },
  );
  expect(result.tile).toEqual([600, 600, 1]);
  expect(result.sheet).toEqual([1800, 1200, 1]);
  expect(result.iconError / (80 * 80 * 3)).toBeLessThan(2);
});

test("a color swatch is converted to sRGB, not just relabeled", async ({ page }) => {
  const swatch = await page.evaluate(async () => {
    const { crop, renderTile } = window.printTest;
    const pixels = new ImageData(600, 600, { colorSpace: "display-p3" });
    pixels.data.fill(255);
    pixels.data.set([192, 96, 64, 255]);
    const image = await createImageBitmap(pixels);
    const tile = renderTile(image, crop(image));
    image.close();
    return { input: pixels.colorSpace, output: tile.colorSpace, rgba: [...tile.data.slice(0, 4)] };
  });
  if (swatch.input === "display-p3") {
    expect(swatch.output).toBe("srgb");
    // Allow a unit of rounding across color management implementations.
    for (const [channel, expected] of [206, 89, 54].entries()) {
      expect(Math.abs(Number(swatch.rgba[channel]) - expected)).toBeLessThanOrEqual(1);
    }
  } else {
    expect(swatch.rgba).toEqual([192, 96, 64, 255]);
  }
});

test("repeated edits match one transform of the original, never a preview or stale revision", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { PhotoSession, crop, renderTile } = window.printTest;
    const source = new OffscreenCanvas(1600, 1200);
    const context = source.getContext("2d");
    if (!context) throw new Error("No chart surface");
    const grid = context.createImageData(1600, 1200);
    for (let y = 0; y < 1200; y++) {
      for (let x = 0; x < 1600; x++) {
        const i = (y * 1600 + x) * 4;
        grid.data[i] = x % 251;
        grid.data[i + 1] = y % 251;
        grid.data[i + 2] = ((x + y) % 2) * 255;
        grid.data[i + 3] = 255;
      }
    }
    context.putImageData(grid, 0, 0);
    const session = new PhotoSession();
    const bytes = await source.convertToBlob();
    await session.select(bytes);
    const first = session.snapshot().photo;
    if (!first) throw new Error("No chart");
    first.preview.getContext("2d")?.clearRect(0, 0, 1280, 960);
    const original = await session.withOriginal(first, (image) => renderTile(image, crop(first)));
    const obsolete = session.withOriginal(first, (image) => renderTile(image, crop(first)));
    let final: ImageData | undefined;
    for (const frame of [
      { center: { x: 710, y: 650 }, rotation: -8, scale: 0.85 },
      { center: { x: 840, y: 585 }, rotation: 12, scale: 1.25 },
      { rotation: (Math.atan2(3, 4) * 180) / Math.PI, scale: 0.75 },
    ]) {
      session.edit();
      const photo = session.snapshot().photo;
      if (!photo) throw new Error("Lost chart");
      final = await session.withOriginal(photo, (image) => renderTile(image, crop(photo, frame)));
      if (!final) throw new Error("Missing adjustment");
    }
    // A 3:4:5 triangle scaled by 3/4, centered over (800, 600).
    const reference = new OffscreenCanvas(600, 600).getContext("2d", { willReadFrequently: true });
    if (!reference || !final) throw new Error("Missing comparison");
    reference.imageSmoothingQuality = "high";
    reference.setTransform(0.6, 0.45, -0.45, 0.6, 90, -420);
    const bitmap = await createImageBitmap(bytes);
    reference.drawImage(bitmap, 0, 0);
    bitmap.close();
    const expected = reference.getImageData(0, 0, 600, 600).data;
    const offset = (22 * 600 + 17) * 4;
    return {
      initialPixel: Array.from(original?.data.slice(offset, offset + 4) ?? []),
      discarded: (await obsolete) === undefined,
      firstDifference: final.data.findIndex((value, i) => value !== expected[i]),
    };
  });
  expect(result).toEqual({
    initialPixel: [15, 71, 255, 255],
    discarded: true,
    firstDifference: -1,
  });
});

test("invalid geometry or one nonopaque pixel blocks printing before compositing", async ({
  page,
}) => {
  const outcomes = await page.evaluate(async () => {
    const { crop, renderTile, renderSheet, RenderError } = window.printTest;
    function blocked(use: () => ImageData) {
      try {
        use();
        return false;
      } catch (error) {
        if (!(error instanceof RenderError)) throw error;
        return true;
      }
    }
    const pixels = new ImageData(620, 620);
    pixels.data.fill(255);
    pixels.data[3] = 0; // Outside the crop.
    const original = await createImageBitmap(pixels);
    const valid = crop(original);
    const tile = renderTile(original, valid);
    const missingEdge = crop(original, { center: { x: 299.999, y: 310 } });
    const invalid = blocked(() => renderTile(original, missingEdge));
    const larger = crop({ width: 644, height: 620 });
    const uncovered = blocked(() => renderTile(original, larger));
    original.close();
    const holes = [];
    for (const [x, y, alpha] of [
      [10, 10, 254],
      [181, 314, 0],
      [609, 609, 128],
    ] as const) {
      const i = (y * 620 + x) * 4 + 3;
      pixels.data[i] = alpha;
      const image = await createImageBitmap(pixels);
      holes.push(blocked(() => renderTile(image, valid)));
      image.close();
      pixels.data[i] = 255;
    }
    const second = new ImageData(tile.data.slice(), 600, 600);
    second.data[0] = 42;
    const pair = renderSheet(tile, second);
    second.data[3] = 254;
    const small = new ImageData(599, 600);
    small.data.fill(255);
    return {
      invalid,
      uncovered,
      holes,
      pair: [pair.data[(300 * 1800 + 150) * 4], pair.data[(300 * 1800 + 1050) * 4]],
      transparent: blocked(() => renderSheet(tile, second)),
      wrongSize: blocked(() => renderSheet(small)),
    };
  });
  expect(outcomes).toEqual({
    invalid: true,
    uncovered: true,
    holes: [true, true, true],
    pair: [255, 42],
    transparent: true,
    wrongSize: true,
  });
});

test("downsampling cannot hide gaps in the original rotated crop footprint", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { PhotoSession, crop, fitCrop, renderTile, RenderError } = window.printTest;
    const source = new OffscreenCanvas(2400, 2400);
    const context = source.getContext("2d");
    if (!context) throw new Error("No chart surface");
    context.fillRect(0, 0, 2400, 2400);
    context.clearRect(1199, 0, 2, 2400);
    const session = new PhotoSession();
    await session.select(await source.convertToBlob());
    const photo = session.snapshot().photo;
    if (!photo) throw new Error("No chart");
    const full = fitCrop({
      source: photo,
      age: "Adult",
      marks: {
        leftEye: { x: 880, y: 960 },
        rightEye: { x: 1520, y: 960 },
        crown: { x: 1200, y: 240 },
        chin: { x: 1200, y: 1680 },
      },
    });
    function accepted(image: ImageBitmap, frame: typeof full) {
      if (!frame.ok) throw new Error("Unexpected geometry failure");
      try {
        renderTile(image, frame);
        return true;
      } catch (error) {
        if (!(error instanceof RenderError)) throw error;
        return false;
      }
    }
    const stripe = await session.withOriginal(photo, (image) => accepted(image, full));
    session.reset();
    const rotated = crop(source, { rotation: 45, scale: 0.375 });
    context.fillRect(1199, 0, 2, 2400);
    // Inside the diamond's bounding box but entirely outside the photo.
    context.clearRect(88, 88, 128, 128);
    const outside = await createImageBitmap(source);
    const allowed = accepted(outside, rotated);
    outside.close();
    // The edge x + y = 3531.37 crosses this pixel, but not its center.
    context.clearRect(1800, 1731, 1, 1);
    const edge = await createImageBitmap(source);
    const overlapping = accepted(edge, rotated);
    edge.close();
    return { stripe, allowed, overlapping };
  });
  expect(result).toEqual({ stripe: false, allowed: true, overlapping: false });
});
