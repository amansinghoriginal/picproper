import { expect, test } from "@playwright/test";
import { build } from "vite";
import type { PhotoSession } from "../src/session/PhotoSession";
import { malformedCharts, png } from "./charts";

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
