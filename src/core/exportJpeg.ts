import { printTile } from "../profiles/usPassportPrint";
import type { Size } from "./geometry";
import { huffman, jpegBytes, jpegScan } from "./jpeg";
import { checkRaster, decodePrint, printSheet } from "./render";

declare const verified: unique symbol;
export type VerifiedJpeg = Blob & { readonly [verified]: true };
export class JpegError extends Error {}

function inspect(data: DataView, { width, height }: Size, scan: Uint8Array) {
  if (data.getUint16(0) !== 0xffd8) throw new Error("Invalid JPEG");
  let offset = 2;
  function segment(marker: number, payload: Uint8Array) {
    if (data.getUint16(offset) !== marker || data.getUint16(offset + 2) !== payload.length + 2)
      throw new Error("Unexpected JPEG segment");
    offset += 4;
    for (const value of payload) {
      if (data.getUint8(offset++) !== value) throw new Error("Unexpected JPEG parameters");
    }
  }
  segment(0xffdb, new Uint8Array(65).fill(1, 1));
  const frame = new DataView(new ArrayBuffer(15));
  frame.setUint8(0, 8);
  frame.setUint16(1, height);
  frame.setUint16(3, width);
  const header = new Uint8Array(frame.buffer);
  header.set([3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0], 5);
  segment(0xffc0, header);
  segment(0xffc4, huffman);
  segment(0xffda, Uint8Array.of(3, 1, 0, 2, 0, 3, 0, 0, 63, 0));

  // Native decoders can conceal missing blocks. Require the entire original
  // entropy stream, with only stuffed FF bytes and no additional markers.
  if (!scan.length || offset + scan.length + 2 !== data.byteLength)
    throw new Error("Unexpected JPEG length");
  for (let i = 0; i < scan.length; i++) {
    const byte = data.getUint8(offset++);
    if (byte !== scan[i] || (byte === 255 && data.getUint8(offset) !== 0))
      throw new Error("Unexpected JPEG scan");
  }
  if (data.getUint16(offset) !== 0xffd9) throw new Error("Missing JPEG end");
}

function compare(size: Size, expected: Uint8ClampedArray, actual: Uint8ClampedArray) {
  // Bound local error, not just a sheet-wide average diluted by white margins.
  for (let y = 0; y < size.height; y += 8) {
    for (let x = 0; x < size.width; x += 8) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let row = 0; row < 8; row++) {
          const start = ((y + row) * size.width + x) * 4 + c;
          for (let p = start; p < start + 32; p += 4) {
            const error = Math.abs(Number(expected[p]) - Number(actual[p]));
            if (error > 6) throw new Error("JPEG pixel drift");
            sum += error;
          }
        }
        if (sum > 2 * 64) throw new Error("JPEG block drift");
      }
    }
  }
}

export async function encodeJpeg(pixels: ImageData, signal?: AbortSignal): Promise<VerifiedJpeg> {
  try {
    signal?.throwIfAborted();
    const size = pixels.width === printTile.width ? printTile : printSheet;
    const expected = checkRaster(pixels, size).data.slice();
    const scan = await jpegScan(size, expected, signal);
    signal?.throwIfAborted();
    const file = new Blob([jpegBytes(size, scan)], { type: "image/jpeg" });
    const data = new DataView(await file.arrayBuffer());
    signal?.throwIfAborted();
    if (file.type !== "image/jpeg" || data.byteLength !== file.size)
      throw new Error("Invalid JPEG");
    inspect(data, size, scan);
    compare(size, expected, await decodePrint(file, size, signal));
    return file as VerifiedJpeg;
  } catch {
    throw new JpegError("Couldn’t verify the JPEG. Try again or choose PNG.");
  }
}
