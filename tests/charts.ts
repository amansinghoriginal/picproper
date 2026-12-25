import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

export const marker = "synthetic-private-tag";

function uint32(value: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

export function chunk(name: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
}

export function orientationTag(orientation: number, little = true) {
  const bytes = Buffer.alloc(26);
  const tiff = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, little);
  tiff.setUint32(4, 8, little);
  tiff.setUint16(8, 1, little);
  tiff.setUint16(10, 0x0112, little);
  tiff.setUint16(12, 3, little);
  tiff.setUint32(14, 1, little);
  tiff.setUint16(18, orientation, little);
  return bytes;
}

export function png(orientation = 1, width = 96, height = 64, corrupt = false, lateExif = false) {
  const row = (left: number[], right: number[]) =>
    Buffer.concat([
      Buffer.of(0),
      Buffer.alloc((width / 2) * 3, Buffer.from(left)),
      Buffer.alloc((width / 2) * 3, Buffer.from(right)),
    ]);
  const pixels = corrupt
    ? Buffer.of(0, 0, 0)
    : deflateSync(
        Buffer.concat([
          Buffer.alloc(((3 * width + 1) * height) / 2, row([255, 0, 0], [0, 255, 0])),
          Buffer.alloc(((3 * width + 1) * height) / 2, row([0, 0, 255], [255, 255, 0])),
        ]),
      );
  return taggedPng(width, height, pixels, orientation, lateExif);
}

export function phoneChart() {
  const size = 1000;
  const stride = 1 + size * 3;
  const rows = Buffer.alloc(stride * size, 255);
  for (let y = 0; y < size; y++) rows[y * stride] = 0;
  for (const [cx, cy] of [
    [400, 420],
    [600, 420],
    [500, 180],
    [500, 660],
  ] as const) {
    for (let y = -50; y < 50; y++) {
      for (let x = -50; x < 50; x++) {
        const radius = Math.hypot(x + 0.5, y + 0.5);
        if (radius <= 14 || (radius >= 36 && radius <= 50)) {
          const offset = (cy + y) * stride + 1 + (cx + x) * 3;
          rows.fill(0, offset, offset + 3);
        }
      }
    }
  }
  return taggedPng(size, size, deflateSync(rows), 1, false);
}

export function taggedPng(
  width: number,
  height: number,
  pixels: Buffer,
  orientation: number,
  lateExif: boolean,
) {
  return {
    name: `${marker}.png`,
    mimeType: "image/png",
    buffer: Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", Buffer.concat([uint32(width), uint32(height), Buffer.of(8, 2, 0, 0, 0)])),
      ...(lateExif ? [] : [chunk("eXIf", orientationTag(orientation))]),
      chunk("tEXt", Buffer.from(`Comment\0${marker}`)),
      chunk("IDAT", pixels),
      ...(lateExif ? [chunk("eXIf", orientationTag(orientation, false))] : []),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  };
}

export async function jpegChart(page: Page) {
  const bytes = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = 64;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No 2D context");
      for (const [i, color] of ["red", "lime", "blue", "yellow"].entries()) {
        context.fillStyle = color;
        context.fillRect((i % 2) * 48, i < 2 ? 0 : 32, 48, 32);
      }
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 1),
      );
      if (!blob) throw new Error("No JPEG encoder");
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }),
  );
  return (orientation: number) => ({
    name: `${marker}.jpg`,
    mimeType: "image/jpeg",
    buffer: Buffer.concat([
      bytes.subarray(0, 2),
      Buffer.of(255, 225, 0, 34),
      Buffer.from("Exif\0\0"),
      orientationTag(orientation),
      bytes.subarray(2),
    ]),
  });
}

export function interlacedPng(lastFilter = 0) {
  // A 3 × 3 grayscale Adam7 chart has six nonempty rows across five passes.
  const rows = Buffer.of(0, 40, 0, 80, 0, 120, 160, 0, 100, 0, 140, lastFilter, 200, 220, 240);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.concat([uint32(3), uint32(3), Buffer.of(8, 0, 0, 0, 1)])),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export async function malformedCharts(page: Page) {
  const jpeg = (await jpegChart(page))(1).buffer;
  const scan = jpeg.indexOf(Buffer.of(0xff, 0xda)) + 2;
  const emptyScan = Buffer.concat([
    jpeg.subarray(0, scan + jpeg.readUInt16BE(scan)),
    Buffer.of(0xff, 0xd9),
  ]);

  const bytes = png().buffer;
  const idat = bytes.indexOf("IDAT") - 4;
  const end = idat + 12 + bytes.readUInt32BE(idat);
  const badCrc = Buffer.from(bytes);
  badCrc.writeUInt8(badCrc.readUInt8(end - 1) ^ 1, end - 1);
  const rows = inflateSync(bytes.subarray(idat + 8, end - 4));
  rows[0] = 5;
  const badFilter = Buffer.concat([
    bytes.subarray(0, idat),
    chunk("IDAT", deflateSync(rows)),
    bytes.subarray(end),
  ]);
  return { emptyScan, badCrc, badFilter, badInterlacedFilter: interlacedPng(5) };
}
