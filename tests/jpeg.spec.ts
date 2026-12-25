import { expect, test } from "@playwright/test";
import { marker } from "./charts";
import { installPrintFixture } from "./printTest";
import { readPrintJpeg } from "./readPrintJpeg";

installPrintFixture();

test("only the complete, untagged scan survives final JPEG verification", async ({ page }) => {
  const tile = await page.evaluateHandle(() => {
    const tile = new ImageData(600, 600);
    tile.data.fill(255);
    let seed = 42;
    for (let p = 0; p < 600 * 8 * 4; p++) {
      seed = Math.imul(seed, 1664525) + 1013904223;
      if (p % 4 !== 3) tile.data[p] = seed >>> 24;
    }
    return tile;
  });
  const valid = Buffer.from(
    await tile.evaluate(async (tile) => {
      const copy = new ImageData(tile.data.slice(), 600, 600);
      const pending = window.printTest.encodeJpeg(copy);
      copy.data.fill(0);
      return [...new Uint8Array(await (await pending).arrayBuffer())];
    }),
  );
  readPrintJpeg(valid, 600, 600);
  const frame = valid.indexOf(Buffer.of(255, 192));
  const scan = valid.indexOf(Buffer.of(255, 218)) + 14;
  const escaped = valid.indexOf(Buffer.of(255, 0), scan);
  expect(escaped).toBeGreaterThan(scan);

  function change(index: number, value: number) {
    const result = Buffer.from(valid);
    result[index] = value;
    return result;
  }
  function tag(id: number, text: string, position = 2) {
    const payload = Buffer.from(`${text}\0${marker}`);
    return Buffer.concat([
      valid.subarray(0, position),
      Buffer.of(255, id, 0, payload.length + 2),
      payload,
      valid.subarray(position),
    ]);
  }
  const bad = {
    signature: change(0, 0),
    wrongLength: change(4, 255),
    quantization: change(7, 0),
    progressive: change(frame + 1, 194),
    precision: change(frame + 4, 12),
    height: change(frame + 6, 0),
    width: change(frame + 8, 0),
    component: change(frame + 10, 82),
    subsampled: change(frame + 11, 34),
    profile: tag(226, "ICC_PROFILE"),
    density: tag(224, "JFIF"),
    thumbnail: tag(225, "Exif"),
    unknownApp: tag(239, "data"),
    comment: tag(254, "comment", valid.length - 2),
    unescaped: change(escaped + 1, 225),
    empty: Buffer.concat([valid.subarray(0, scan), Buffer.of(255, 217)]),
    truncated: valid.subarray(0, -1),
    trailing: Buffer.concat([valid, Buffer.from(marker)]),
  };
  for (const [name, file] of Object.entries(bad)) {
    expect(() => readPrintJpeg(file, 600, 600), name).toThrow();
  }
  // Even a decoder that accepts early EOI or conceals damaged blocks must not pass.
  const missingBlock = Buffer.concat([valid.subarray(0, -5), Buffer.of(255, 217)]);
  const altered = change(scan, valid.readUInt8(scan) ^ 1);
  const cases = Object.entries({ valid, ...bad, missingBlock, altered, mime: valid }).map(
    ([name, bytes]) => ({ name, base64: bytes.toString("base64") }),
  );
  const results = await tile.evaluate(async (pixels, cases) => {
    const { encodeJpeg, JpegError } = window.printTest;
    const NativeBlob = Blob;
    const accepted: string[] = [];
    const decoded: string[] = [];
    const decode = window.createImageBitmap;
    for (const { name, base64 } of cases) {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      window.Blob = class extends NativeBlob {
        constructor() {
          super([bytes], { type: name === "mime" ? "image/png" : "image/jpeg" });
        }
      };
      window.createImageBitmap = new Proxy(decode, {
        apply(target, receiver, args) {
          decoded.push(name);
          return Reflect.apply(target, receiver, args);
        },
      });
      try {
        await encodeJpeg(pixels);
        accepted.push(name);
      } catch (error) {
        if (!(error instanceof JpegError)) throw error;
      } finally {
        window.Blob = NativeBlob;
        window.createImageBitmap = decode;
      }
    }
    return { accepted, decoded };
  }, cases);
  expect(results).toEqual({ accepted: ["valid"], decoded: ["valid"] });
});

test("JPEG checks every alpha, individual channel and local drift budget on decode", async ({
  page,
}) => {
  const outcome = await page.evaluate(async (tag) => {
    const { encodeJpeg, JpegError } = window.printTest;
    const tile = new ImageData(600, 600);
    tile.data.fill(255);
    async function accepted(source: ImageData) {
      try {
        await encodeJpeg(source);
        return true;
      } catch (error) {
        if (!(error instanceof JpegError) || error.message.includes(tag) || error.cause)
          throw error;
        return false;
      }
    }
    const small = new ImageData(600, 599);
    small.data.fill(255);
    const transparent = new ImageData(tile.data.slice(), 600, 600);
    transparent.data[transparent.data.length - 1] = 254;
    const wide = new ImageData(600, 600, { colorSpace: "display-p3" });
    wide.data.fill(255);
    const invalid = [
      await accepted(small),
      await accepted(transparent),
      wide.colorSpace === "display-p3" && (await accepted(wide)),
    ];
    const decode = window.createImageBitmap;
    window.createImageBitmap = async () => {
      throw new Error(tag);
    };
    const failed = await accepted(tile);
    const results = [];
    for (const image of [small, transparent, tile]) {
      const bitmap = await decode(image);
      window.createImageBitmap = async () => bitmap;
      results.push((await accepted(tile)) && bitmap.width === 0);
      if (bitmap.width !== 0) throw new Error("Decode not released");
    }
    for (const [count, error] of [
      [1, 6],
      [1, 7],
      [64, 2],
      [64, 3],
    ] as const) {
      const shifted = new ImageData(tile.data.slice(), 600, 600);
      for (let p = 0; p < count; p++) {
        shifted.data[4 * ((p >> 3) * 600 + (p % 8)) + 1] = 255 - error;
      }
      const bitmap = await decode(shifted);
      window.createImageBitmap = async () => bitmap;
      results.push(await accepted(tile));
    }
    window.createImageBitmap = decode;
    return { invalid, failed, results };
  }, marker);
  expect(outcome).toEqual({
    invalid: [false, false, false],
    failed: false,
    results: [false, false, true, true, false, true, false],
  });
});
