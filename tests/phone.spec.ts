import { expect, test } from "@playwright/test";
import { colorCharts } from "../src/core/colorCharts";
import { chunk, jpegChart, marker, orientationTag } from "./charts";
import { gridChart } from "./gridChart";
import { installPrintFixture } from "./printTest";
import { openPrivate, root } from "./privacy";
import { readPrintPng } from "./readPrintPng";

const heic = Buffer.from(colorCharts.nclx, "base64");
const srgb = Buffer.from(heic);
srgb.writeUInt16BE(1, srgb.indexOf("nclx") + 4);
const jpeg = Buffer.from(colorCharts.jpeg, "base64");
const app2 = jpeg.indexOf("ICC_PROFILE") - 4;
const untaggedJpeg = Buffer.concat([
  jpeg.subarray(0, app2),
  jpeg.subarray(app2 + 2 + jpeg.readUInt16BE(app2 + 2)),
]);
const landscape = Buffer.from(colorCharts.png, "base64");
const exif = orientationTag(6);
const rotatedJpeg = Buffer.concat([
  jpeg.subarray(0, 2),
  Buffer.of(255, 225, 0, 34),
  Buffer.from("Exif\0\0"),
  exif,
  jpeg.subarray(2),
]);
const rotatedPng = Buffer.concat([
  landscape.subarray(0, 33),
  chunk("eXIf", exif),
  landscape.subarray(33),
]);

function dcfJpeg(space: number, index?: string) {
  // Big-endian TIFF: primary IFD -> EXIF IFD -> optional interoperability IFD.
  const tiff = Buffer.concat([
    Buffer.from(
      "4d4d002a00000008 0001 87690004000000010000001a 00000000".replaceAll(" ", ""),
      "hex",
    ),
    Buffer.of(0, index ? 2 : 1),
    Buffer.from("a001000300000001", "hex"),
    Buffer.of(space >> 8, space, 0, 0),
    index ? Buffer.from("a00500040000000100000038", "hex") : Buffer.alloc(0),
    Buffer.alloc(4),
    ...(index
      ? [Buffer.from("00010001000200000004", "hex"), Buffer.from(index), Buffer.alloc(5)]
      : []),
  ]);
  return Buffer.concat([
    untaggedJpeg.subarray(0, 2),
    Buffer.of(0xff, 0xe1, 0, tiff.length + 8),
    Buffer.from("Exif\0\0"),
    tiff,
    untaggedJpeg.subarray(2),
  ]);
}

test("a picker-provided JPEG opens offline; failed phone originals offer local recovery", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, root, true);
  const input = page.locator("input[type=file]");
  const formats = (await input.getAttribute("accept"))?.split(",");
  expect(formats).toEqual(
    expect.arrayContaining(["image/jpeg", "image/png", "image/heic", "image/heif"]),
  );
  const compatible = (await jpegChart(page))(6);
  const picked = { name: `${marker}.heif`, mimeType: "image/heif", buffer: compatible.buffer };
  await input.setInputFiles(picked);
  const preview = page.getByRole("img", { name: "Selected photo" }).locator("canvas");
  await expect(preview).toHaveAttribute("width", "64");
  await check();
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = new Proxy(decode, {
      apply(target, receiver, args) {
        if (args[0] instanceof Blob && args[0].type === "image/heic")
          throw new Error("No HEIC decoder");
        return Reflect.apply(target, receiver, args);
      },
    });
  });
  await input.setInputFiles({ ...picked, buffer: gridChart });
  await expect(page.getByRole("alert")).toContainText("On your device, export a high-quality JPEG");
  await expect(preview).toHaveAttribute("width", "64");
  await check();
  await input.setInputFiles(compatible);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await close();
});

test.describe("phone stills and Display P3", () => {
  installPrintFixture();

  for (const [description, type, source, width, height] of [
    ["JPEG", "image/jpeg", rotatedJpeg, 128, 192],
    ["PNG", "image/png", rotatedPng, 128, 192],
    ["sRGB HEIC", "image/heic", srgb, 128, 192],
    ["HEIC with NCLX", "image/heic", heic, 128, 192],
    ["HEIF grid with ICC", "image/heic", gridChart, 1024, 1536],
  ] as const) {
    test(`${description}: verify upright sRGB pixels or require a compatible copy`, async ({
      page,
    }) => {
      const result = await page.evaluate(
        async ({ type, bytes, width, height }) => {
          const { PhotoSession, fitCrop, renderTile, encodePng } = window.printTest;
          const original = new Blob([new Uint8Array(bytes)], { type });
          function samples(image: ImageBitmap | HTMLCanvasElement) {
            const ctx = new OffscreenCanvas(2, 2).getContext("2d", { colorSpace: "srgb" });
            if (!ctx) throw new Error("No sRGB context");
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(image, 0, 0, 2, 2);
            return [...ctx.getImageData(0, 0, 2, 2).data].filter((_, i) => i % 4 !== 3);
          }
          // Characterize the native path separately; never infer support from the user agent.
          const native = await createImageBitmap(original).catch(() => undefined);
          const nativePixels = native && samples(native);
          native?.close();
          const session = new PhotoSession();
          await session.select(new File([original], "not-a-jpeg.jpg", { type: "image/jpeg" }));
          const { photo, error } = session.snapshot();
          if (!photo) return { nativePixels, error };
          const x = width / 2;
          const y = height / 2;
          const marks = {
            leftEye: { x: x - width / 8, y: y - width / 10 },
            rightEye: { x: x + width / 8, y: y - width / 10 },
            crown: { x, y: y - width * 0.4 },
            chin: { x, y: y + width * 0.2 },
          };
          const crop = fitCrop(
            { source: photo, age: "Adult", marks },
            { center: { x, y }, rotation: 0, scale: 600 / width },
          );
          const tile = await session.withOriginal(photo, (bitmap) => renderTile(bitmap, crop));
          if (!tile) throw new Error("Missing crop");
          return {
            nativePixels,
            size: [photo.width, photo.height],
            preview: samples(photo.preview),
            tile: [...new Uint8Array(await (await encodePng(tile)).arrayBuffer())],
          };
        },
        { type, bytes: [...source], width, height },
      );
      // Independent D65 Display P3 -> sRGB references after 90° clockwise rotation.
      const expected =
        source === srgb
          ? [60, 100, 200, 200, 100, 50, 225, 190, 85, 120, 200, 80]
          : [45, 101, 207, 215, 93, 31, 232, 188, 60, 89, 203, 56];
      const matches = (pixels: number[]) =>
        expected.every((n, i) => Math.abs(n - Number(pixels[i])) <= 5);
      // Native PNG EXIF can be ignored; our PNG path applies it itself.
      const native = result.nativePixels;
      const supportsColor =
        native &&
        (matches(native) ||
          (type === "image/png" &&
            matches([
              ...native.slice(6, 9),
              ...native.slice(0, 3),
              ...native.slice(9),
              ...native.slice(3, 6),
            ])));
      if (!supportsColor) {
        expect(result.error).toContain("high-quality JPEG copy in sRGB");
        expect(result.tile).toBeUndefined();
        return;
      }
      expect(result.size).toEqual([width, height]);
      expect(matches(result.preview ?? [])).toBe(true);
      const pixels = readPrintPng(Buffer.from(result.tile ?? []), 600, 600);
      const samples = [150, 450].flatMap((y) =>
        [150, 450].flatMap((x) => {
          const i = (600 * y + x) * 3;
          return [...pixels.subarray(i, i + 3)];
        }),
      );
      expect(matches(samples), `${description}: ${samples}`).toBe(true);
    });
  }

  test("a decoder silently ignoring the P3 profile cannot replace an edited photo", async ({
    page,
  }) => {
    const profile = landscape.indexOf("iCCP") - 4;
    const untagged = Buffer.concat([
      landscape.subarray(0, profile),
      landscape.subarray(profile + 12 + landscape.readUInt32BE(profile)),
    ]);
    const outcome = await page.evaluate(
      async ({ raw, p3 }) => {
        const session = new window.printTest.PhotoSession();
        const base = new Blob([new Uint8Array(raw)], { type: "image/png" });
        await session.select(base);
        session.edit("Baby");
        const edited = session.snapshot().photo;
        if (!edited) throw new Error("Missing base");
        const decode = window.createImageBitmap;
        window.createImageBitmap = () => decode(base);
        await session.select(new Blob([new Uint8Array(p3)]));
        return { error: session.snapshot().error, current: session.isCurrent(edited) };
      },
      { raw: [...untagged], p3: [...landscape] },
    );
    expect(outcome.current).toBe(true);
    expect(outcome.error).toContain("high-quality JPEG copy in sRGB");
  });

  test("unverified NCLX, ICC and DCF signals preserve the edit and offer local recovery", async ({
    page,
  }) => {
    const identity = Buffer.from(heic);
    identity.writeUInt16BE(0, identity.indexOf("nclx") + 8);
    const identitySrgb = Buffer.from(srgb);
    identitySrgb.writeUInt16BE(0, identitySrgb.indexOf("nclx") + 8);
    const limited = Buffer.from(heic);
    limited[limited.indexOf("nclx") + 10] = 0;
    const profile = jpeg.indexOf("ICC_PROFILE") + 14;
    const future = Buffer.from(jpeg);
    future[profile + 8] = 5;
    const printer = Buffer.from(jpeg);
    printer.write("prtr", profile + 12);
    const invalid = {
      identity,
      identitySrgb,
      limited,
      future,
      printer,
      adobe: dcfJpeg(0xffff, "R03"),
      explicit: dcfJpeg(2),
    };
    const outcomes = await page.evaluate(
      async ({ base, bad }) => {
        const session = new window.printTest.PhotoSession();
        await session.select(new Blob([new Uint8Array(base)]));
        session.edit("Child");
        const edited = session.snapshot().photo;
        if (!edited) throw new Error("Missing starting photo");
        let attempts = 0;
        window.createImageBitmap = new Proxy(window.createImageBitmap, {
          apply(target, receiver, args) {
            attempts++;
            return Reflect.apply(target, receiver, args);
          },
        });
        const results = [];
        for (const bytes of bad) {
          await session.select(new Blob([new Uint8Array(bytes)]));
          results.push({
            attempts,
            current: session.isCurrent(edited),
            error: session.snapshot().error,
          });
        }
        return results;
      },
      { base: [...untaggedJpeg], bad: Object.values(invalid).map((file) => [...file]) },
    );
    for (const [i, key] of Object.keys(invalid).entries()) {
      expect(outcomes[i], key).toEqual({
        attempts: 0,
        current: true,
        error: expect.stringContaining("On your device, export a high-quality JPEG copy in sRGB"),
      });
    }
  });

  test("untagged, sRGB and uncalibrated JPEGs without an Adobe RGB designation still open", async ({
    page,
  }) => {
    const files = [untaggedJpeg, dcfJpeg(1, "R98"), dcfJpeg(0xffff)];
    const states = await page.evaluate(
      async (inputs) => {
        const session = new window.printTest.PhotoSession();
        const results = [];
        for (const bytes of inputs) {
          await session.select(new Blob([new Uint8Array(bytes)]));
          const { photo, error } = session.snapshot();
          results.push([photo?.width, photo?.height, error]);
        }
        return results;
      },
      files.map((file) => [...file]),
    );
    expect(states).toEqual(files.map(() => [192, 128, undefined]));
  });

  test("reject malformed boxes, wrong brands, oversize grids and unknown color before decode", async ({
    page,
  }) => {
    const huge = Buffer.from(gridChart);
    huge.writeUInt32BE(8193, huge.lastIndexOf("ispe") + 8);
    const sequence = Buffer.from(heic);
    sequence.write("msf1", 8);
    const pq = Buffer.from(heic);
    pq.writeUInt16BE(16, pq.indexOf("nclx") + 6);
    const badProfile = Buffer.from(jpeg);
    badProfile.write("CMYK", badProfile.indexOf("RGB "));
    const truncated = heic.subarray(0, heic.length - 1);
    const broken = Buffer.from(heic);
    broken.writeUInt32BE(0xffffffff, broken.indexOf("ipco") - 4);
    const result = await page.evaluate(
      async (inputs) => {
        let attempts = 0;
        window.createImageBitmap = async () => {
          attempts++;
          throw new Error("Unexpected decode");
        };
        const session = new window.printTest.PhotoSession();
        const errors = [];
        for (const input of inputs) {
          await session.select(new Blob([new Uint8Array(input)]));
          errors.push(session.snapshot().error);
        }
        return { attempts, errors };
      },
      [huge, sequence, pq, badProfile, truncated, broken].map((file) => [...file]),
    );
    expect(result.attempts).toBe(0);
    expect(result.errors[0]).toContain("too large");
    for (const error of result.errors.slice(1)) expect(error).toContain("high-quality JPEG");
  });
});
