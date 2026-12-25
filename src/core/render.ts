import { printTile, usPassportPrint } from "../profiles/usPassportPrint";
import type { CropResult, Size } from "./geometry";

const { pixelsPerInch } = usPassportPrint.preferences;
export const printSheet = { width: 6 * pixelsPerInch, height: 4 * pixelsPerInch } as const;

export class RenderError extends Error {}

function surface({ width, height }: Size) {
  const context = new OffscreenCanvas(width, height).getContext("2d", {
    alpha: true,
    colorSpace: "srgb",
    willReadFrequently: true,
  });
  if (!context) throw new RenderError("Couldn’t prepare the photo. Try again.");
  return context;
}

function checked(pixels: ImageData, { width, height }: Size) {
  const { data } = pixels;
  if (
    pixels.width !== width ||
    pixels.height !== height ||
    // sRGB-only implementations don't expose ImageData.colorSpace.
    ("colorSpace" in pixels && pixels.colorSpace !== "srgb") ||
    !(data instanceof Uint8ClampedArray) ||
    data.length !== width * height * 4
  ) {
    throw new RenderError("Couldn’t verify the photo’s size or color. Try again.");
  }
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      throw new RenderError(
        "The crop has empty or transparent areas. Adjust it or choose another photo.",
      );
    }
  }
  return pixels;
}

/** Pass the upright bitmap borrowed from PhotoSession.withOriginal, never a preview. */
export function renderTile(original: ImageBitmap, crop: CropResult) {
  if (!crop.ok) throw new RenderError("Check the marks and framing before using this photo.");
  const context = surface(printTile);
  context.setTransform(crop.forward);
  context.imageSmoothingQuality = "high";
  // Leave the backing pixels transparent so neither alpha nor missed corners can hide.
  context.drawImage(original, 0, 0);
  return checked(context.getImageData(0, 0, printTile.width, printTile.height), printTile);
}

export function renderSheet(left: ImageData, right = left) {
  checked(left, printTile);
  if (right !== left) checked(right, printTile);

  const { width, height } = printSheet;
  const context = surface(printSheet);
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "black";
  const top = (height - printTile.height) / 2;
  const margin = (width / 2 - printTile.width) / 2;
  const gap = 12;
  const tick = 36;
  for (const [index, tile] of [left, right].entries()) {
    const start = margin + (index * width) / 2;
    context.putImageData(tile, start, top);
    for (const x of [start, start + printTile.width]) {
      context.fillRect(x - 1, top - gap - tick, 2, tick);
      context.fillRect(x - 1, top + printTile.height + gap, 2, tick);
    }
    for (const y of [top, top + printTile.height]) {
      context.fillRect(start - gap - tick, y - 1, tick, 2);
      context.fillRect(start + printTile.width + gap, y - 1, tick, 2);
    }
  }
  context.fillRect((width - pixelsPerInch) / 2, height - top / 2, pixelsPerInch, 2);
  return checked(context.getImageData(0, 0, width, height), printSheet);
}
