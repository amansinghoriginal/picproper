import { crc32, deflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

export const marker = "synthetic-private-tag";

function uint32(value: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function chunk(name: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
}

function orientationTag(orientation: number) {
  return Buffer.from([
    73,
    73,
    42,
    0,
    8,
    0,
    0,
    0,
    1,
    0,
    18,
    1,
    3,
    0,
    1,
    0,
    0,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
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
  return {
    name: `${marker}.png`,
    mimeType: "image/png",
    buffer: Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", Buffer.concat([uint32(width), uint32(height), Buffer.of(8, 2, 0, 0, 0)])),
      ...(lateExif ? [] : [chunk("eXIf", orientationTag(orientation))]),
      chunk("tEXt", Buffer.from(`Comment\0${marker}`)),
      chunk("IDAT", pixels),
      ...(lateExif ? [chunk("eXIf", orientationTag(orientation))] : []),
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
