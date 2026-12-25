import { printTile } from "../profiles/usPassportPrint";
import type { Size } from "./geometry";
import { checkChunkCrc, checkPngRows, chunkCrc } from "./png";
import { checkRaster, printSheet } from "./render";

declare const verified: unique symbol;
export type VerifiedPng = Blob & { readonly [verified]: true };
export class PngError extends Error {}

function chunk(name: string, payload: Uint8Array) {
  const bytes = new Uint8Array(12 + payload.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, payload.length);
  bytes.set(new TextEncoder().encode(name), 4);
  bytes.set(payload, 8);
  view.setUint32(bytes.length - 4, chunkCrc(view, 0, bytes.length));
  return bytes;
}

async function encode({ width, height }: Size, rgba: Uint8ClampedArray) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2], 8); // RGB8, no interlace or optional chunks.

  const rows = new Uint8Array(height * (1 + width * 3));
  let offset = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (i % (width * 4) === 0) offset++; // Filter 0 at the start of each row.
    rows[offset++] = Number(rgba[i]);
    rows[offset++] = Number(rgba[i + 1]);
    rows[offset++] = Number(rgba[i + 2]);
  }
  const stream = new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return new Blob(
    [
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
      chunk("IHDR", header),
      chunk("IDAT", compressed),
      chunk("IEND", new Uint8Array()),
    ],
    { type: "image/png" },
  );
}

async function inspect(file: Blob, { width, height }: Size) {
  const data = new DataView(await file.arrayBuffer());
  if (
    file.type !== "image/png" ||
    data.byteLength !== file.size ||
    data.getUint32(0) !== 0x89504e47 ||
    data.getUint32(4) !== 0x0d0a1a0a
  ) {
    throw new Error("Invalid PNG");
  }
  let offset = 8;
  function read(name: string) {
    const start = offset;
    const length = data.getUint32(start);
    offset += length + 12;
    if (
      offset > data.byteLength ||
      String.fromCharCode(...new Uint8Array(data.buffer, start + 4, 4)) !== name
    ) {
      throw new Error("Unexpected PNG chunk");
    }
    checkChunkCrc(data, start, offset);
    return new Uint8Array(data.buffer, start + 8, length);
  }
  const header = read("IHDR");
  if (
    header.length !== 13 ||
    data.getUint32(16) !== width ||
    data.getUint32(20) !== height ||
    header[8] !== 8 ||
    header[9] !== 2 ||
    header[10] !== 0 ||
    header[11] !== 0 ||
    header[12] !== 0
  ) {
    throw new Error("Unexpected PNG header");
  }
  const pixels = read("IDAT");
  if (!pixels.length || read("IEND").length || offset !== data.byteLength) {
    throw new Error("Unexpected PNG data");
  }
  await checkPngRows(data, [pixels]);
}

async function compare(file: Blob, size: Size, expected: Uint8ClampedArray) {
  const image = await createImageBitmap(file);
  try {
    const { width, height } = size;
    if (image.width !== width || image.height !== height) throw new Error("Unexpected PNG size");
    const context = new OffscreenCanvas(width, height).getContext("2d", {
      colorSpace: "srgb",
      alpha: true,
      willReadFrequently: true,
    });
    if (!context) throw new Error("Missing canvas");
    context.drawImage(image, 0, 0);
    const { data } = checkRaster(context.getImageData(0, 0, width, height), size);
    for (let i = 0; i < expected.length; i++) {
      if (expected[i] !== data[i]) throw new Error("Unexpected PNG pixels");
    }
  } finally {
    image.close();
  }
}

export async function encodePng(pixels: ImageData): Promise<VerifiedPng> {
  try {
    const size = pixels.width === printTile.width ? printTile : printSheet;
    const expected = checkRaster(pixels, size).data.slice();
    const file = await encode(size, expected);
    await inspect(file, size);
    await compare(file, size, expected);
    return file as VerifiedPng;
  } catch {
    throw new PngError("Couldn’t verify the PNG. Try preparing the photo again.");
  }
}
