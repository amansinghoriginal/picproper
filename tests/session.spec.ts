import { expect, test } from "@playwright/test";
import { build } from "vite";
import type { PhotoSession } from "../src/session/PhotoSession";
import { jpegChart, malformedCharts, png } from "./charts";
import { gridChart } from "./gridChart";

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

test("approval binds the checked pixels to the current photo, framing and guidance", async ({
  page,
}) => {
  const result = await page.evaluate(
    async (bytes) => {
      const session = new window.sessionModule.PhotoSession();
      await session.select(new Blob([new Uint8Array(bytes)]));
      const current = () => {
        const { photo } = session.snapshot();
        if (!photo) throw new Error("Missing photo");
        return photo;
      };
      session.place("leftEye", { x: 200, y: 200 });
      session.place("rightEye", { x: 300, y: 200 });
      session.place("crown", { x: 250, y: 100 });
      session.place("chin", { x: 250, y: 350 });
      session.confirmMarks();
      const first = current();
      const tooEarly = session.approve(first, "override");
      // Drain the serialized original reads; no timers or test hooks in the app.
      await session.withOriginal(first, () => {});
      const bypass = session.approve(first, "use");
      const approved = session.approve(first, "override");
      if (!approved) throw new Error("Override failed");
      const selected = session.isApproved(approved);
      const samePixels = approved.tile === current().review?.pixels?.tile;
      const duplicate = session.approve(first, "override");
      session.adjust({ horizontal: 3 });
      const stale = session.isApproved(approved);
      await session.withOriginal(current(), () => {});
      const oldDecision = session.approve(first, "override");
      const corrected = session.approve(current(), "override");
      if (!corrected) throw new Error("Correction failed");
      session.edit("Baby");
      const changed = session.isApproved(corrected);
      const preserved = current().review?.framing.horizontal;
      session.reset();
      return {
        tooEarly,
        bypass,
        selected,
        samePixels,
        duplicate,
        stale,
        oldDecision,
        changed,
        preserved,
      };
    },
    [...png(1, 500, 500).buffer],
  );
  expect(result).toEqual({
    tooEarly: undefined,
    bypass: undefined,
    selected: true,
    samePixels: true,
    duplicate: undefined,
    stale: false,
    oldDecision: undefined,
    changed: false,
    preserved: 3,
  });
});

test("a stale crop check cannot change a later manual decision", async ({ page }) => {
  const result = await page.evaluate(
    async (bytes) => {
      let release = () => {};
      let checks = 0;
      const session = new window.sessionModule.PhotoSession(async () => {
        if (++checks === 2) throw new Error("Unavailable");
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { warnings: ["Obsolete"], unavailable: [] };
      });
      await session.select(new Blob([new Uint8Array(bytes)]));
      session.place("leftEye", { x: 350, y: 400 });
      session.place("rightEye", { x: 650, y: 400 });
      session.place("crown", { x: 500, y: 200 });
      session.place("chin", { x: 500, y: 700 });
      session.confirmMarks();
      const first = session.snapshot().photo;
      if (!first) throw new Error("Missing photo");
      await session.withOriginal(first, () => {});
      const early = session.approve(first, "use") || session.approve(first, "override");
      session.adjust({ horizontal: 3 });
      const next = session.snapshot().photo;
      if (!next) throw new Error("Missing revision");
      await session.withOriginal(next, () => {});
      const selected = session.approve(next, "use");
      release();
      await session.withOriginal(first, () => {});
      return {
        early,
        checks,
        unavailable: session.snapshot().photo?.review?.checks?.unavailable,
        selected: selected && session.isApproved(selected),
      };
    },
    [...png(1, 1000, 1000).buffer],
  );
  expect(result).toEqual({
    early: undefined,
    checks: 2,
    unavailable: ["optional photo checks"],
    selected: true,
  });
});

test("approvals follow import order, not review order, and cannot cross photos", async ({
  page,
}) => {
  const results = await page.evaluate(
    async (bytes) => {
      const session = new window.sessionModule.PhotoSession();
      const source = new Blob([new Uint8Array(bytes)]);
      await session.add([source, source, source], 6);
      const [first, second, third] = session.snapshot().items;
      if (!first || first.loading || !second || second.loading || !third || third.loading) {
        throw new Error("Missing photos");
      }
      async function review(id: number) {
        session.open(id);
        session.place("leftEye", { x: 200, y: 200 });
        session.place("rightEye", { x: 300, y: 200 });
        session.place("crown", { x: 250, y: 100 });
        session.place("chin", { x: 250, y: 350 });
        session.confirmMarks();
        const photo = session.snapshot().photo;
        if (!photo) throw new Error("Missing crop");
        await session.withOriginal(photo, () => {});
        return photo;
      }
      const c = await review(third.id);
      const approvedC = session.approve(c, "override");
      const tileC = session.snapshot().photo?.review?.pixels?.canvas;
      const b = await review(second.id);
      const approvedB = session.approve(b, "override");
      const a = await review(first.id);
      const wrong = session.approve(c, "override");
      const approvedA = session.approve(a, "override");
      if (!approvedA || !approvedB || !approvedC || !tileC) throw new Error("Missing approval");
      const queue = () => session.approvals().map((approval) => approval.id);
      const original = queue();
      session.open(second.id);
      session.skip();
      const skipped = queue();
      session.open(second.id);
      const revived = session.isApproved(approvedB);
      session.adjust({ horizontal: 3 });
      session.open(first.id);
      session.undo();
      const edited = queue();
      const untouched = session.isApproved(approvedC) && session.approvals()[0] === approvedC;
      session.open();
      session.edit("Child");
      const changed = queue();
      const framing = session.snapshot().items[1];
      const released = tileC.width;
      session.remove(third.id);
      const stale = await session.withOriginal(c, () => true);
      session.reset();
      return {
        wrong,
        original,
        skipped,
        revived,
        edited,
        untouched,
        changed,
        released,
        stale,
        framing: framing && !framing.loading && framing.review?.framing.horizontal,
        previews: [first.preview.width, second.preview.width, third.preview.width],
      };
    },
    [...png(1, 500, 500).buffer],
  );
  expect(results).toEqual({
    wrong: undefined,
    original: [1, 2, 3],
    skipped: [1, 3],
    revived: false,
    edited: [3],
    untouched: true,
    changed: [],
    framing: 3,
    released: 0,
    stale: undefined,
    previews: [0, 0, 0],
  });
});

test("reopening a pending review shares only the unchanged in-flight crop", async ({ page }) => {
  const results = await page.evaluate(
    async (bytes) => {
      const source = new Blob([new Uint8Array(bytes)]);
      const decode = window.createImageBitmap;
      const outcomes = [];
      for (const action of ["return", "leave", "edit", "remove"]) {
        const session = new window.sessionModule.PhotoSession();
        await session.select(source);
        const initial = session.snapshot().photo;
        if (!initial) throw new Error("Missing photo");
        session.place("leftEye", { x: 600, y: 700 });
        session.place("rightEye", { x: 1000, y: 700 });
        session.place("crown", { x: 800, y: 320 });
        session.place("chin", { x: 800, y: 1120 });
        const images: ImageBitmap[] = [];
        let release = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        let started = () => {};
        const paused = new Promise<void>((resolve) => {
          started = resolve;
        });
        window.createImageBitmap = new Proxy(decode, {
          async apply(target, receiver, args) {
            const image = await Reflect.apply(target, receiver, args);
            images.push(image);
            if (images.length === 1) {
              started();
              await gate;
            }
            return image;
          },
        });
        session.confirmMarks();
        await paused;
        for (let i = 0; i < 3; i++) {
          session.open();
          session.open(initial.id);
        }
        if (action === "leave") session.open();
        if (action === "edit") session.adjust({ horizontal: 3 });
        if (action === "remove") session.remove(initial.id);
        release();
        // Drain the serial queue with a stale revision, without another decode.
        await session.withOriginal(initial, () => {});
        if (action === "leave") {
          session.open(initial.id);
          await session.withOriginal(initial, () => {});
        }
        window.createImageBitmap = decode;
        const { photo } = session.snapshot();
        const canvas = photo?.review?.pixels?.canvas;
        outcomes.push([action, images.length, canvas?.width, photo?.review?.framing.horizontal]);
        session.reset();
        if (initial.preview.width || canvas?.width || images.some((image) => image.width))
          throw new Error("Retained pixels");
      }
      return outcomes;
    },
    [...png(1, 1600, 1600).buffer],
  );
  expect(results).toEqual([
    ["return", 1, 600, 0],
    ["leave", 2, 600, 0],
    ["edit", 2, 600, 3],
    ["remove", 1, undefined, undefined],
  ]);
});

test("late renders and transparent originals cannot supply pixels or approval", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const session = new window.sessionModule.PhotoSession();
    const source = new OffscreenCanvas(800, 800);
    const context = source.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.fillRect(0, 0, 800, 800);
    async function confirm() {
      await session.select(await source.convertToBlob());
      session.place("leftEye", { x: 300, y: 350 });
      session.place("rightEye", { x: 500, y: 350 });
      session.place("crown", { x: 400, y: 160 });
      session.place("chin", { x: 400, y: 560 });
      session.confirmMarks();
    }
    const decode = window.createImageBitmap.bind(window);
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = () => {};
    const paused = new Promise<void>((resolve) => {
      started = resolve;
    });
    let reads = 0;
    window.createImageBitmap = (async (blob: Blob, options: ImageBitmapOptions) => {
      const image = await decode(blob, options);
      if (++reads === 2) {
        started();
        await gate;
      }
      return image;
    }) as typeof createImageBitmap;
    await confirm();
    await paused;
    session.adjust({ zoom: 50 });
    release();
    async function blocked() {
      const { photo } = session.snapshot();
      if (!photo) throw new Error("No photo");
      await session.withOriginal(photo, () => {});
      const review = session.snapshot().photo?.review;
      return {
        geometry: review?.crop.ok,
        pixels: !!review?.pixels,
        transparent: !!review?.error?.includes("transparent"),
        approved: !!session.approve(photo, "override") || !!session.approve(photo, "use"),
      };
    }
    const late = await blocked();
    context.clearRect(400, 400, 1, 1);
    await confirm();
    return [late, await blocked()];
  });
  expect(result).toEqual([
    { geometry: false, pixels: false, transparent: false, approved: false },
    { geometry: true, pixels: false, transparent: true, approved: false },
  ]);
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

test("discarded HEIF imports and original reads stop after the pending decode stage", async ({
  page,
}) => {
  const outcomes = await page.evaluate(
    async ({ grid, next }) => {
      const heif = new Blob([new Uint8Array(grid)]);
      const png = new Blob([new Uint8Array(next)]);
      const Canvas = window.OffscreenCanvas;
      const decode = window.createImageBitmap;
      const results = [];
      for (const original of [false, true]) {
        for (const pauseAt of ["probe", "full"]) {
          const session = new window.sessionModule.PhotoSession();
          const stages: string[] = [];
          const images: ImageBitmap[] = [];
          let release = () => {};
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          let started = () => {};
          const paused = new Promise<void>((resolve) => {
            started = resolve;
          });
          let armed = false;
          window.OffscreenCanvas = new Proxy(Canvas, {
            construct(target, args) {
              if (args[0] === 1024 && args[1] === 1536) stages.push("conversion");
              return Reflect.construct(target, args);
            },
          });
          // Emulate a color-correct HEIF decoder even where the native codec is absent.
          window.createImageBitmap = new Proxy(decode, {
            async apply(target, receiver, args) {
              const blob = args[0];
              if (!(blob instanceof Blob) || blob.type !== "image/heic")
                return Reflect.apply(target, receiver, args);
              const full = blob.size === heif.size;
              const surface = full ? new Canvas(1024, 1536) : new Canvas(128, 192);
              const context = surface.getContext("2d");
              if (!context) throw new Error("No synthetic decoder");
              for (const [i, color] of ["#2d65cf", "#d75d1f", "#e8bc3c", "#59cb38"].entries()) {
                context.fillStyle = color;
                context.fillRect((i % 2) * 64, i < 2 ? 0 : 96, 64, 96);
              }
              const image = surface.transferToImageBitmap();
              images.push(image);
              const stage = full ? "full" : "probe";
              stages.push(stage);
              if (armed && stage === pauseAt) {
                started();
                await gate;
              }
              return image;
            },
          });
          if (original) await session.select(heif);
          const photo = session.snapshot().photo;
          if (original && !photo) throw new Error("Missing HEIF");
          stages.length = 0;
          armed = true;
          const pending = photo
            ? session.withOriginal(photo, () => stages.push("used"))
            : session.add([heif, png], 6);
          await paused;
          if (original) session.reset();
          else session.remove(session.snapshot().items[0]?.id ?? -1);
          const replacement = original && session.select(png);
          release();
          await Promise.all([pending, replacement]);
          const { items, notices, error } = session.snapshot();
          const [kept] = items;
          if (
            items.length !== 1 ||
            !kept ||
            kept.loading ||
            kept.width !== 96 ||
            error ||
            notices.length
          )
            throw new Error("Lost next photo or revived cancelled work");
          if (images.some((image) => image.width)) throw new Error("Leaked decoder bitmap");
          results.push(stages);
          session.reset();
        }
      }
      return results;
    },
    { grid: [...gridChart], next: [...png().buffer] },
  );
  expect(outcomes).toEqual([["probe"], ["probe", "full"], ["probe"], ["probe", "full"]]);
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
