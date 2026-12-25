import { expect, test } from "@playwright/test";
import { build } from "vite";
import type { PhotoSession } from "../src/session/PhotoSession";
import { jpegChart, malformedCharts, png } from "./charts";

declare global {
  interface Window {
    sessionModule: { PhotoSession: typeof PhotoSession };
  }
}

// Exercise the editor/renderer contract in a browser without shipping test hooks.
test.beforeEach(async ({ page }) => {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      lib: { entry: "src/session/PhotoSession.ts", name: "sessionModule", formats: ["iife"] },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  if (!bundle || !("output" in bundle)) throw new Error("Missing session module");
  await page.addScriptTag({ content: bundle.output[0].code });
});

test("full-size reads are upright, fresh, scoped to a revision and released", async ({ page }) => {
  const result = await page.evaluate(
    async (bytes) => {
      const session = new window.sessionModule.PhotoSession();
      const source = new Blob([new Uint8Array(bytes)]);
      await session.select(source);
      const photo = session.snapshot().photo;
      if (!photo) throw new Error("No photo");
      photo.preview.getContext("2d")?.clearRect(0, 0, photo.preview.width, photo.preview.height);
      const images: ImageBitmap[] = [];
      function read(image: ImageBitmap) {
        images.push(image);
        const context = document.createElement("canvas").getContext("2d");
        context?.drawImage(image, 0, 0);
        return [image.width, image.height, ...(context?.getImageData(2, 2, 1, 1).data ?? [])];
      }
      const first = await session.withOriginal(photo, read);
      session.edit();
      const afterEdit = session.isCurrent(photo);
      const stale = await session.withOriginal(photo, read);
      const edited = session.snapshot().photo;
      if (!edited) throw new Error("No edit");
      const second = await session.withOriginal(edited, read);
      const changed = await session.withOriginal(edited, () => {
        session.edit("Baby");
        return "obsolete";
      });
      session.reset();
      await session.select(source);
      return {
        size: [photo.width, photo.height],
        first,
        second,
        afterEdit,
        stale,
        changed,
        released: images.map((image) => image.width),
        reused: session.isCurrent(photo),
      };
    },
    [...png(6, 2560, 1600).buffer],
  );
  expect(result).toEqual({
    size: [1600, 2560],
    first: [1600, 2560, 0, 0, 255, 255],
    second: [1600, 2560, 0, 0, 255, 255],
    afterEdit: false,
    stale: undefined,
    changed: undefined,
    released: [0, 0],
    reused: false,
  });
});

test("only a valid, current alignment can hand off a confirmed crop", async ({ page }) => {
  const result = await page.evaluate(
    async (bytes) => {
      const session = new window.sessionModule.PhotoSession();
      await session.select(new Blob([new Uint8Array(bytes)]));
      const state = () => session.snapshot().photo?.alignment.state;
      session.place("leftEye", { x: 520, y: 1080 });
      session.place("rightEye", { x: 1080, y: 1080 });
      session.place("crown", { x: 800, y: 400 });
      session.confirmMarks();
      const missing = state();
      session.place("chin", { x: 800, y: 2600 });
      session.confirmMarks();
      const outside = state();
      session.place("chin", { x: 800, y: 1360 });
      const valid = state();
      session.confirmMarks();
      const confirmed = session.snapshot().photo;
      if (confirmed?.alignment.state !== "confirmed") throw new Error("No confirmed crop");
      const { crop } = confirmed.alignment;
      session.place("chin", { x: 800, y: 1361 });
      session.undo();
      return {
        missing,
        outside,
        valid,
        restored: state(),
        headHeight: crop.measurements.headHeight,
        stale: await session.withOriginal(confirmed, () => true),
      };
    },
    [...png(6, 2560, 1600).buffer],
  );
  expect(result.missing).toBe("placing");
  expect(result.outside).not.toBe("confirmed");
  expect(result.valid).toBe("ready");
  expect(result.restored).toBe("ready");
  expect(result.headHeight).toBeCloseTo(360);
  expect(result.stale).toBeUndefined();
});

test("reusing a point or writing through old marks cannot alter confirmation or undo", async ({
  page,
}) => {
  const result = await page.evaluate(
    async (bytes) => {
      const session = new window.sessionModule.PhotoSession();
      await session.select(new Blob([new Uint8Array(bytes)]));
      const left = { x: 350, y: 400 };
      session.place("leftEye", left);
      const early = session.snapshot().photo?.alignment.marks;
      if (!early?.leftEye) throw new Error("Missing eye");
      session.place("rightEye", { x: 650, y: 400 });
      session.place("crown", { x: 500, y: 200 });
      session.place("chin", { x: 500, y: 700 });
      session.confirmMarks();
      const confirmed = session.snapshot().photo;
      if (confirmed?.alignment.state !== "confirmed" || !confirmed.previous)
        throw new Error("Missing confirmation or history");
      left.x = 750;
      const afterReuse = confirmed.alignment.marks.leftEye.x;
      Reflect.set(early.leftEye, "x", 800);
      Reflect.set(confirmed.alignment.marks, "leftEye", left);
      Reflect.set(confirmed.previous.marks, "leftEye", left);
      const current = session.isCurrent(confirmed);
      const afterWrites = session.snapshot().photo?.alignment.marks.leftEye?.x;
      session.undo();
      const restored = session.snapshot().photo?.alignment.marks.leftEye?.x;
      return { afterReuse, current, afterWrites, restored };
    },
    [...png(1, 1000, 1000).buffer],
  );
  expect(result).toEqual({ afterReuse: 350, current: true, afterWrites: 350, restored: 350 });
});

test("a JPEG with an appended gain map opens only the primary still", async ({ page }) => {
  const primary = (await jpegChart(page))(1).buffer;
  const empty = (await malformedCharts(page)).emptyScan;
  const result = await page.evaluate(
    async ({ primary, empty }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 24;
      canvas.height = 16;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No 2D context");
      context.fillStyle = "#808080";
      context.fillRect(0, 0, 24, 16);
      const gain = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg"),
      );
      if (!gain) throw new Error("No JPEG encoder");
      const session = new window.sessionModule.PhotoSession();
      const withGain = (bytes: number[]) =>
        new Blob([new Uint8Array(bytes), gain], { type: "image/jpeg" });
      await session.select(withGain(primary));
      session.edit();
      const photo = session.snapshot().photo;
      if (!photo) throw new Error("No primary image");
      for (const invalid of [empty, primary.slice(0, -2)]) {
        await session.select(withGain(invalid));
        if (!session.isCurrent(photo) || !session.snapshot().error)
          throw new Error("Accepted an empty scan or missing primary EOI");
      }
      return {
        preview: [photo.preview.width, photo.preview.height],
        full: await session.withOriginal(photo, (image) => [image.width, image.height]),
      };
    },
    { primary: [...primary], empty: [...empty] },
  );
  expect(result).toEqual({ preview: [96, 64], full: [96, 64] });
});

test("malformed replacements leave the edited revision and its original intact", async ({
  page,
}) => {
  const bad = await malformedCharts(page);
  for (const [name, bytes] of Object.entries(bad)) {
    const outcome = await page.evaluate(
      async ({ valid, invalid }) => {
        const session = new window.sessionModule.PhotoSession();
        await session.select(new Blob([new Uint8Array(valid)]));
        session.edit("Child");
        const current = session.snapshot().photo;
        if (!current) throw new Error("No starting photo");
        await session.select(new Blob([new Uint8Array(invalid)]));
        const { error, photo } = session.snapshot();
        return {
          recovery: error?.includes("fresh copy"),
          preserved: current === photo && session.isCurrent(current),
          width: await session.withOriginal(current, (image) => image.width),
        };
      },
      { valid: [...png(6).buffer], invalid: [...bytes] },
    );
    expect.soft(outcome, name).toEqual({ recovery: true, preserved: true, width: 64 });
  }
});

test("full-size PNG orientation does not rely on native EXIF support", async ({ page }) => {
  const result = await page.evaluate(
    async (bytes) => {
      const session = new window.sessionModule.PhotoSession();
      const decode = window.createImageBitmap.bind(window);
      window.createImageBitmap = (async (image: Blob, options: ImageBitmapOptions) => {
        // Emulate a decoder that ignores the synthetic chart's EXIF chunk.
        if (image instanceof Blob && (await image.slice(37, 41).text()) === "eXIf") {
          const raw = new Blob([image.slice(0, 33), image.slice(71)], { type: image.type });
          return decode(raw, options);
        }
        return decode(image, options);
      }) as typeof createImageBitmap;
      await session.select(new Blob([new Uint8Array(bytes)]));
      const photo = session.snapshot().photo;
      if (!photo) throw new Error("No starting photo");
      const full = await session.withOriginal(photo, (image) => {
        const context = document.createElement("canvas").getContext("2d");
        context?.drawImage(image, 0, 0);
        return [image.width, image.height, ...(context?.getImageData(2, 2, 1, 1).data ?? [])];
      });
      return { preview: [photo.preview.width, photo.preview.height], full };
    },
    [...png(6).buffer],
  );
  expect(result).toEqual({ preview: [64, 96], full: [64, 96, 0, 0, 255, 255] });
});

test("an interrupted decode cannot replace a newer photo or revive a reset session", async ({
  page,
}) => {
  const outcomes = await page.evaluate(
    async ({ oldBytes, newBytes }) => {
      const session = new window.sessionModule.PhotoSession();
      const first = new Blob([new Uint8Array(oldBytes)]);
      const second = new Blob([new Uint8Array(newBytes)]);
      const decode = window.createImageBitmap.bind(window);
      const images: ImageBitmap[] = [];
      const results = [];
      for (const action of ["replace", "cancel", "reset"]) {
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        let started = () => {};
        const paused = new Promise<void>((resolve) => {
          started = resolve;
        });
        window.createImageBitmap = (async (blob: Blob, options: ImageBitmapOptions) => {
          const image = await decode(blob, options);
          images.push(image);
          started();
          await gate;
          return image;
        }) as typeof createImageBitmap;
        const obsolete = session.select(first);
        await paused;
        window.createImageBitmap = decode;
        const next =
          action === "replace"
            ? session.select(second)
            : action === "cancel"
              ? session.cancel()
              : session.reset();
        release();
        await Promise.all([obsolete, next]);
        const { photo, pending, error } = session.snapshot();
        results.push([photo?.width, pending, error]);
      }
      return { results, released: images.map((image) => image.width) };
    },
    { oldBytes: [...png(1).buffer], newBytes: [...png(6).buffer] },
  );
  expect(outcomes).toEqual({
    results: [
      [64, false, undefined],
      [64, false, undefined],
      [undefined, false, undefined],
    ],
    released: [0, 0, 0],
  });
});
