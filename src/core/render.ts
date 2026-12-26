import { printTile, usPassportPrint } from "../profiles/usPassportPrint";
import { edgeTolerance } from "./fit";
import { type CropResult, mapPoint, type Size } from "./geometry";

const { pixelsPerInch } = usPassportPrint.preferences;
export const printSheet = { width: 6 * pixelsPerInch, height: 4 * pixelsPerInch } as const;

export class RenderError extends Error {}

const uncovered = "The crop has empty or transparent areas. Adjust it or choose another photo.";

function surface({ width, height }: Size) {
  const context = new OffscreenCanvas(width, height).getContext("2d", {
    alpha: true,
    colorSpace: "srgb",
    willReadFrequently: true,
  });
  if (!context) throw new RenderError("Couldn’t prepare the photo. Try again.");
  return context;
}

export function checkRaster(pixels: ImageData, { width, height }: Size) {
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
    if (data[i] !== 255) throw new RenderError(uncovered);
  }
  return pixels;
}

export async function decodePrint(file: Blob, size: Size, signal?: AbortSignal) {
  const image = await createImageBitmap(file);
  try {
    signal?.throwIfAborted();
    const { width, height } = size;
    if (image.width !== width || image.height !== height) throw new Error("Unexpected print size");
    const context = surface(size);
    context.drawImage(image, 0, 0);
    return checkRaster(context.getImageData(0, 0, width, height), size).data;
  } finally {
    image.close();
  }
}

function checkSource(
  original: ImageBitmap,
  { forward, inverse }: Extract<CropResult, { ok: true }>,
) {
  const corners = [
    { x: 0, y: 0 },
    { x: printTile.width, y: 0 },
    { x: 0, y: printTile.height },
    { x: printTile.width, y: printTile.height },
  ].map((point) => mapPoint(inverse, point));
  function bounds(axis: "x" | "y") {
    const coordinates = corners.map((point) => point[axis]);
    return [
      Math.floor(Math.min(...coordinates) + edgeTolerance),
      Math.ceil(Math.max(...coordinates) - edgeTolerance),
    ] as const;
  }
  const [left, right] = bounds("x");
  const [top, bottom] = bounds("y");
  if (
    left < 0 ||
    top < 0 ||
    right > original.width ||
    bottom > original.height ||
    left >= right ||
    top >= bottom
  ) {
    throw new RenderError(uncovered);
  }

  // Downsampling can skip even a fully transparent stripe. Inspect 1:1 bands
  // (at most 2 MiB each at the import limit), replacing rather than blending.
  const width = right - left;
  const band = surface({ width, height: Math.min(64, bottom - top) });
  band.globalCompositeOperation = "copy";
  const radiusX = (Math.abs(forward.a) + Math.abs(forward.c)) / 2;
  const radiusY = (Math.abs(forward.b) + Math.abs(forward.d)) / 2;
  for (let y = top; y < bottom; y += band.canvas.height) {
    const rows = Math.min(band.canvas.height, bottom - y);
    band.drawImage(original, left, y, width, rows, 0, 0, width, rows);
    const { data } = band.getImageData(0, 0, width, rows);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 255) continue;
      // The bounds test both source axes. Also require overlap on both tile
      // axes, including partial pixels but excluding the rotated waste corners.
      const index = (i - 3) / 4;
      const center = mapPoint(forward, {
        x: left + (index % width) + 0.5,
        y: y + Math.floor(index / width) + 0.5,
      });
      if (
        center.x + radiusX > edgeTolerance &&
        center.x - radiusX < printTile.width - edgeTolerance &&
        center.y + radiusY > edgeTolerance &&
        center.y - radiusY < printTile.height - edgeTolerance
      ) {
        throw new RenderError(uncovered);
      }
    }
  }
}

/** Pass the upright bitmap borrowed from PhotoSession.withOriginal, never a preview. */
export function renderTile(original: ImageBitmap, crop: CropResult) {
  if (!crop.ok) throw new RenderError("Check the marks and framing before using this photo.");
  checkSource(original, crop);
  const context = surface(printTile);
  context.setTransform(crop.forward);
  context.imageSmoothingQuality = "high";
  // Leave the backing pixels transparent so neither alpha nor missed corners can hide.
  context.drawImage(original, 0, 0);
  return checkRaster(context.getImageData(0, 0, printTile.width, printTile.height), printTile);
}

// Draw the 40-unit artwork from ui/mark.svg locally, even if the logo failed to load.
function drawMark(context: OffscreenCanvasRenderingContext2D) {
  const inset = 96;
  context.save();
  context.translate(printSheet.width - inset - 80, inset);
  context.scale(2, 2);
  context.fillStyle = "#304fe8";
  context.beginPath();
  context.roundRect(0, 0, 40, 40, 11);
  context.fill();
  context.strokeStyle = "white";
  context.lineWidth = 2.5;
  context.lineCap = context.lineJoin = "round";
  context.stroke(new Path2D("M8 15V9h6m12 0h6v6m0 10v6h-6m-12 0H8v-6"));
  context.fillStyle = "white";
  context.beginPath();
  context.arc(20, 16, 4.5, 0, Math.PI * 2);
  context.fill();
  context.fill(new Path2D("M12 28a8 6 0 0 1 16 0Z"));
  context.restore();
}

export function renderSheet(left: ImageData, right = left) {
  checkRaster(left, printTile);
  if (right !== left) checkRaster(right, printTile);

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
  const ruler = height - top / 2;
  context.fillRect((width - pixelsPerInch) / 2, ruler, pixelsPerInch, 2);
  drawMark(context);
  context.fillStyle = "#18223c";
  context.font = "500 40px system-ui, sans-serif";
  context.textAlign = "center";
  context.fillText("Check: 1 inch (25.4 mm)", width / 2, ruler + 48, 2 * pixelsPerInch);
  return checkRaster(context.getImageData(0, 0, width, height), printSheet);
}
