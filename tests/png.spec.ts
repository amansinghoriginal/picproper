import { deflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { chunk, marker, png } from "./charts";
import { installPrintFixture } from "./printTest";
import { readPrintPng } from "./readPrintPng";

installPrintFixture();

test("tagged input produces clean RGB tiles and an exact two-up sheet with a one-inch line", async ({
  page,
}) => {
  const source = png(6, 600, 600).buffer;
  const result = await page.evaluate(
    async (bytes) => {
      const { PhotoSession, crop, renderTile, renderSheet, encodePng } = window.printTest;
      const session = new PhotoSession();
      const original = new Blob([new Uint8Array(bytes)]);
      await session.select(original);
      const photo = session.snapshot().photo;
      if (!photo) throw new Error("No chart");
      const tile = await session.withOriginal(photo, (image) => renderTile(image, crop(photo)));
      if (!tile) throw new Error("Missing tile");
      const sheet = renderSheet(tile);
      const pending = encodePng(tile);
      tile.data.fill(0); // The asynchronous checks must use the same snapshot as the encoder.
      const single = await pending;
      const pair = await encodePng(sheet);
      return {
        types: [single.type, pair.type],
        single: [...new Uint8Array(await single.arrayBuffer())],
        pair: [...new Uint8Array(await pair.arrayBuffer())],
        original: [...new Uint8Array(await original.arrayBuffer())],
      };
    },
    [...source],
  );
  expect(Buffer.from(result.original).equals(source)).toBe(true);
  expect(result.types).toEqual(["image/png", "image/png"]);
  const single = Buffer.from(result.single);
  const pair = Buffer.from(result.pair);
  for (const file of [single, pair]) expect(file.includes(marker)).toBe(false);
  const tile = readPrintPng(single, 600, 600);
  const sheet = readPrintPng(pair, 1800, 1200);

  // EXIF orientation 6 moves the blue/yellow half to the left.
  const half = (rgb: string) => Buffer.alloc(300 * 3, Buffer.from(rgb, "hex"));
  const top = Buffer.concat([half("0000ff"), half("ff0000")]);
  const bottom = Buffer.concat([half("ffff00"), half("00ff00")]);
  for (let y = 0; y < 600; y++) {
    const row = y < 300 ? top : bottom;
    expect(tile.subarray(y * 1800, (y + 1) * 1800).equals(row)).toBe(true);
    for (const x of [150, 1050]) {
      const start = ((y + 300) * 1800 + x) * 3;
      expect(sheet.subarray(start, start + row.length).equals(row)).toBe(true);
    }
  }
  const ruler = Buffer.alloc(1800 * 3, 255);
  ruler.fill(0, 750 * 3, 1050 * 3);
  for (const y of [1050, 1051]) {
    expect(sheet.subarray(y * 5400, (y + 1) * 5400).equals(ruler)).toBe(true);
  }
});

function candidates() {
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  const header = Buffer.alloc(13);
  header.writeUInt32BE(600, 0);
  header.writeUInt32BE(600, 4);
  header.set([8, 2], 8);
  const first = chunk("IHDR", header);
  const line = Buffer.concat([Buffer.of(0), Buffer.alloc(600 * 3, Buffer.of(31, 74, 130))]);
  const rows = Buffer.alloc(600 * line.length, line);
  const compressed = deflateSync(rows);
  const pixels = chunk("IDAT", compressed);
  const end = chunk("IEND", Buffer.alloc(0));
  const file = (...chunks: Buffer[]) => Buffer.concat([signature, ...chunks]);
  const valid = file(first, pixels, end);
  function corrupt(bytes: Buffer, index: number) {
    const copy = Buffer.from(bytes);
    copy[index] = copy.readUInt8(index) ^ 1;
    return copy;
  }
  const alpha = Buffer.alloc(
    600 * 2401,
    Buffer.concat([Buffer.of(0), Buffer.alloc(2400, Buffer.of(31, 74, 130, 255))]),
  );
  alpha[alpha.length - 1] = 254;
  const rgba = Buffer.from(header);
  rgba[9] = 6;
  const smaller = Buffer.from(header);
  smaller.writeUInt32BE(599, 4);
  const bad = {
    signature: corrupt(valid, 0),
    headerCrc: file(corrupt(first, first.length - 1), pixels, end),
    dataCrc: file(first, corrupt(pixels, pixels.length - 1), end),
    endCrc: corrupt(valid, valid.length - 1),
    order: file(pixels, first, end),
    duplicate: file(first, first, pixels, end),
    extraIdat: file(first, pixels, chunk("IDAT", Buffer.alloc(0)), end),
    unknown: file(first, chunk("ABCD", Buffer.alloc(0)), pixels, end),
    exif: file(first, chunk("eXIf", Buffer.from(marker)), pixels, end),
    profile: file(first, chunk("iCCP", Buffer.from(marker)), pixels, end),
    density: file(first, chunk("pHYs", Buffer.alloc(9)), pixels, end),
    text: file(first, pixels, chunk("tEXt", Buffer.from(`Comment\0${marker}`)), end),
    bounds: file(first, corrupt(pixels, 0), end),
    truncated: valid.subarray(0, -1),
    missingEnd: file(first, pixels),
    nonemptyEnd: file(first, pixels, chunk("IEND", Buffer.of(0))),
    trailing: Buffer.concat([valid, Buffer.from(marker)]),
    extraCompressedData: file(
      first,
      chunk("IDAT", Buffer.concat([compressed, Buffer.from(marker)])),
      end,
    ),
    badStream: file(first, chunk("IDAT", corrupt(compressed, compressed.length - 1)), end),
    extraRow: file(first, chunk("IDAT", deflateSync(Buffer.concat([rows, line]))), end),
    transparent: file(chunk("IHDR", rgba), chunk("IDAT", deflateSync(alpha)), end),
    resized: file(
      chunk("IHDR", smaller),
      chunk("IDAT", deflateSync(rows.subarray(line.length))),
      end,
    ),
  };
  const changed = file(first, chunk("IDAT", deflateSync(corrupt(rows, rows.length - 1))), end);
  return { valid, changed, bad };
}

test("both readers reject corrupt, resized, transparent, tagged or appended files", async ({
  page,
}) => {
  const { valid, changed, bad } = candidates();
  for (const [name, file] of Object.entries(bad)) {
    expect(() => readPrintPng(file, 600, 600), name).toThrow();
  }
  const rgb = readPrintPng(valid, 600, 600);
  expect(readPrintPng(changed, 600, 600).equals(rgb)).toBe(false);

  // Substitute complete files at the encoder boundary, including a valid control.
  const files = Object.entries({ valid, changed, ...bad }).map(([name, file]) => ({
    name,
    bytes: [...file],
  }));
  const accepted = await page.evaluate(async (files) => {
    const { encodePng, PngError } = window.printTest;
    const tile = new ImageData(600, 600);
    for (let i = 0; i < tile.data.length; i += 4) tile.data.set([31, 74, 130, 255], i);
    const NativeBlob = Blob;
    const accepted = [];
    for (const { name, bytes } of files) {
      window.Blob = class extends NativeBlob {
        constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
          super(options?.type === "image/png" ? [new Uint8Array(bytes)] : parts, options);
        }
      };
      try {
        await encodePng(tile);
        accepted.push(name);
      } catch (error) {
        if (!(error instanceof PngError)) throw error;
      } finally {
        window.Blob = NativeBlob;
      }
    }
    return accepted;
  }, files);
  expect(accepted).toEqual(["valid"]);
});

test("invalid rasters and failed or inaccurate decodes block export without exposing details", async ({
  page,
}) => {
  const result = await page.evaluate(async (privateTag) => {
    const { encodePng, PngError } = window.printTest;
    async function blocked(pixels: ImageData) {
      try {
        await encodePng(pixels);
        return false;
      } catch (error) {
        return error instanceof PngError && !error.message.includes(privateTag) && !error.cause;
      }
    }
    const tile = new ImageData(600, 600);
    tile.data.fill(255);
    tile.data[tile.data.length - 1] = 254;
    const transparent = await blocked(tile);
    const small = new ImageData(599, 600);
    small.data.fill(255);
    const wrongSize = await blocked(small);
    const wide = new ImageData(600, 600, { colorSpace: "display-p3" });
    wide.data.fill(255);
    const wrongSpace = wide.colorSpace !== "display-p3" || (await blocked(wide));
    tile.data.fill(255);
    const decode = window.createImageBitmap;
    window.createImageBitmap = async () => {
      throw new Error(privateTag);
    };
    const failed = await blocked(tile);
    const faded = new ImageData(tile.data.slice(), 600, 600);
    faded.data[3] = 254;
    const changed = new ImageData(tile.data.slice(), 600, 600);
    changed.data[0] = 254;
    const readbacks = [];
    for (const pixels of [small, faded, changed]) {
      const image = await decode(pixels);
      window.createImageBitmap = async () => image;
      readbacks.push((await blocked(tile)) && image.width === 0);
    }
    window.createImageBitmap = decode;
    return { transparent, wrongSize, wrongSpace, failed, readbacks };
  }, marker);
  expect(result).toEqual({
    transparent: true,
    wrongSize: true,
    wrongSpace: true,
    failed: true,
    readbacks: [true, true, true],
  });
});
