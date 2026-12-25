import { readFile } from "node:fs/promises";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Suggestion } from "../../src/vision/landmarks";
import { measure } from "../evaluation/measure";
import { observePrivacy } from "../observePrivacy";
import { serveBuild } from "../offlineServer";
import { alignSquareChart } from "../printTest";
import { inspect } from "../privacy";
import { readPrintPng } from "../readPrintPng";
import type { current } from "../staticFiles";
import { fixture, samples } from "./build";

interface Audit {
  jobs: number;
  crops: number;
  faces?: string;
  replies: number;
  stopped: boolean;
  revoked: boolean;
  init: number;
  elapsed: number;
  result?: Suggestion | null;
}

declare global {
  interface Window {
    inference: Audit;
    staleReply: () => void;
    lateFaces: () => void;
  }
}

export async function audit(context: BrowserContext, setup = "") {
  const problems: string[] = [];
  context.on("console", (message) => {
    if (["Blocked by CSP", "Connection attempt", "Storage operation"].includes(message.text()))
      problems.push(message.text());
  });
  context.on("weberror", () => problems.push("page error"));
  context.on("request", (request) => {
    if (!/^(blob:)?http:\/\/127\.0\.0\.1:\d+\//.test(request.url())) problems.push("external");
  });
  await context.addInitScript(observePrivacy, setup);
  await context.addInitScript(() => {
    if (location.protocol === "about:") return;
    const state: Audit = {
      jobs: 0,
      crops: 0,
      replies: 0,
      stopped: false,
      revoked: false,
      init: 0,
      elapsed: 0,
    };
    window.inference = state;
    window.Worker = new Proxy(Worker, {
      construct(target, args) {
        const worker = Reflect.construct(target, args) as Worker;
        if (args[1]?.name !== "landmarks") return worker;
        let cropId: number | undefined;
        window.lateFaces = () =>
          worker.dispatchEvent(
            new MessageEvent("message", { data: { id: cropId, result: "multiple" } }),
          );
        window.staleReply = () =>
          worker.dispatchEvent(
            new MessageEvent("message", {
              data: {
                id: 1,
                result: {
                  leftEye: { x: 200, y: 250 },
                  rightEye: { x: 400, y: 250 },
                  chin: { x: 300, y: 450 },
                },
              },
            }),
          );
        let start = performance.now();
        const stop = worker.terminate.bind(worker);
        worker.terminate = () => {
          state.stopped = true;
          stop();
        };
        const revoke = URL.revokeObjectURL;
        URL.revokeObjectURL = (url) => {
          if (url === args[0]) state.revoked = true;
          revoke(url);
        };
        worker.postMessage = new Proxy(worker.postMessage, {
          apply(target, receiver, args) {
            if (args[0].image && !args[0].original) {
              const { id, image } = args[0];
              if (
                Object.keys(args[0]).sort().join() !== "id,image" ||
                image.width !== 600 ||
                image.height !== 600
              )
                console.error("Storage operation");
              cropId = id;
              state.crops++;
              state.faces = undefined;
            } else if (args[0].image) {
              start = performance.now();
              state.jobs++;
              state.result = undefined;
              if (Object.keys(args[0]).sort().join() !== "id,image,original")
                console.error("Storage operation");
            }
            return Reflect.apply(target, receiver, args);
          },
        });
        worker.addEventListener("message", ({ data }) => {
          if (data === "ready") state.init = performance.now() - start;
          else if (data?.id && data.id === cropId) {
            state.faces = data.result;
            if (
              Object.keys(data).sort().join() !== "id,result" ||
              !["single", "multiple", "uncertain"].includes(data.result)
            )
              console.error("Storage operation");
          } else if (data?.id) {
            state.replies++;
            state.elapsed = performance.now() - start;
            state.result = data.result;
            if (
              Object.keys(data).sort().join() !== "id,result" ||
              (data.result && Object.keys(data.result).sort().join() !== "chin,leftEye,rightEye")
            )
              console.error("Storage operation");
          }
        });
        return worker;
      },
    });
  });
  return problems;
}

export async function probeLandmarks(context: BrowserContext, url: string) {
  // Keep import() in a real module rather than a debugger evaluation.
  const problems = await audit(
    context,
    `
    if (self.name === "landmarks") self.addEventListener("message", ({data}) => {
      if (!data.id) return;
      self.addEventListener("securitypolicyviolation", event => {
        console.error("Denied: " + event.effectiveDirective);
      });
      void fetch("${url}privacy-control").catch(() => {});
      void import("${url}privacy-control").catch(() => {});
    });`,
  );
  const denied = new Set<string>();
  context.on("console", (message) => {
    if (message.text().startsWith("Denied: ")) denied.add(message.text().slice(8));
  });
  return async () => {
    await expect.poll(() => [...denied].sort()).toEqual(["connect-src", "script-src-elem"]);
    expect(problems).toContain("Connection attempt");
    expect(problems).toContain("Blocked by CSP");
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const state = (page: Page) => page.locator("header [role=status]");
const manual = "Mark all points manually.";

async function open(page: Page, url: string, available = true) {
  await page.goto(url);
  await expect(button(page, "Open drawing")).toBeEnabled({ timeout: 12000 });
  await expect(state(page)).toHaveText(available ? "Suggestions available" : manual);
  await expect(page.locator("input[type=file]")).toHaveCount(0);
}

async function save(page: Page, decision = "Use this photo") {
  await button(page, decision).click();
  await page.getByRole("radio", { name: "Individual" }).check();
  const download = page.waitForEvent("download");
  await button(page, "Save PNG").click();
  const bytes = await readFile(await (await download).path());
  readPrintPng(bytes, 600, 600);
  return bytes;
}

export function journeys(real: boolean) {
  let first: typeof current;
  let next: typeof current;
  test.beforeAll(async ({ browser, browserName }, info) => {
    const build = await fixture(browser, real);
    first = await build(info.outputPath(`a-${browserName}`), "Drawing A");
    next = await build(info.outputPath(`b-${browserName}`), "Drawing B");
  });

  test("preloads, reopens offline and measures only the open drawing", async ({
    page,
    browser,
    context,
    browserName,
  }) => {
    const host = await serveBuild("/picproper/", context);
    const problems = await audit(context);
    try {
      host.publish(first);
      await open(page, host.url);
      const init = await page.evaluate(() => window.inference);
      expect(init).toMatchObject({ jobs: 0, stopped: false, revoked: true });
      expect(await inspect(page, host.url, [first])).toEqual([]);
      await host.stop();
      await page.close();
      const offline = await context.newPage();
      await open(offline, host.url);
      const times: number[] = [];
      const { counts, errors } = await measure(
        samples.map((sample) => ({ ...sample, quality: undefined })),
        async (svg) => {
          const index = samples.findIndex((sample) => sample.svg === svg);
          const sample = samples[index];
          if (sample?.suggestion === undefined) throw new Error("Missing drawing reference");
          const label = `${sample.split} ${sample.age} ${sample.variant}`;
          const positive = sample.suggestion !== null;
          await offline.getByLabel("Drawing", { exact: true }).selectOption(String(index));
          await button(offline, "Open drawing").click();
          await offline.waitForFunction((n) => window.inference.replies === n, times.length + 1);
          const { result, elapsed } = await offline.evaluate(() => window.inference);
          times.push(elapsed);
          if (positive) expect(result, label).toBeTruthy();
          else expect(result, label).toBeNull();
          await expect(
            button(offline, positive ? "Place crown" : "Place left eye"),
            label,
          ).toBeFocused();
          await expect(offline.locator(".progress"), label).toContainText(
            positive ? "3 of 4 placed" : "0 of 4 placed",
          );
          if (!positive) await expect(state(offline), label).toHaveText(manual);
          return { suggestion: result };
        },
      );
      expect(times).toHaveLength(26);
      const regressions = Object.entries(counts).filter(([, row]) => row.errors || row.unavailable);
      expect(regressions).toEqual([]);
      if (real) {
        times.sort((a, b) => a - b);
        console.log(
          `${browserName} ${browser.version()}`,
          JSON.stringify({
            init: init.init,
            median: times[12],
            p95: times[24],
            counts,
            errors: Object.fromEntries(
              Object.entries(errors).map(([k, v]) => [k, Number(v.mean.toFixed(4))]),
            ),
          }),
        );
      }
      expect(await inspect(offline, host.url, [first])).toEqual([]);
      const preview = await offline.locator(".board canvas").first().elementHandle();
      await button(offline, "Start over").click();
      expect(await preview?.evaluate((canvas) => (canvas as HTMLCanvasElement).width)).toBe(0);
      expect(await offline.evaluate(() => window.inference.stopped)).toBe(true);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  test("missing or corrupt startup files leave manual saving available", async ({ context }) => {
    const problems = await audit(context);
    for (const fault of ["unavailable", "corrupt"] as const) {
      const host = await serveBuild("/");
      const page = await context.newPage();
      try {
        host.publish(first);
        host.control[fault] = fault === "corrupt" ? "mesh.onnx" : "blazeface.onnx";
        await open(page, host.url, false);
        expect(host.control.failures + host.control.corruptions).toBeGreaterThan(0);
        const requests = host.control.requests;
        await button(page, "Open drawing").click();
        await alignSquareChart(page);
        await expect(button(page, "Use this photo")).toHaveAccessibleDescription(
          /Unavailable: other faces/,
        );
        await save(page);
        await page
          .getByLabel("Drawing", { exact: true })
          .selectOption({ label: "calibration Adult color" });
        await button(page, "Open drawing").click();
        await alignSquareChart(page);
        await expect(button(page, "Use anyway")).toHaveAccessibleDescription(
          /Check the background color.*Unavailable: other faces/,
        );
        await expect(page.locator("#risks li")).toHaveCount(1);
        await save(page, "Use anyway");
        expect(host.control.requests).toBe(requests);
        expect(await page.evaluate(() => window.inference.jobs)).toBe(0);
      } finally {
        await page.close();
        await host.stop();
      }
    }
    expect(problems).toEqual([]);
  });

  test("review warns for two visible faces, not a bystander excluded from the crop", async ({
    page,
    context,
  }) => {
    const host = await serveBuild("/");
    const problems = await audit(context);
    try {
      host.publish(first);
      await open(page, host.url);
      const requests = host.control.requests;
      const override = button(page, "Use anyway");
      const pairs = samples.filter(({ variant }) => variant === "pair");
      expect(pairs).toHaveLength(6);
      for (const [i, sample] of pairs.entries()) {
        const label = `${sample.split} ${sample.age} pair`;
        await page.getByLabel("Drawing", { exact: true }).selectOption({ label });
        await button(page, "Open drawing").click();
        // A replacement can briefly show the previous drawing's manual status.
        await page.waitForFunction((n) => window.inference.replies === n, i + 1);
        await expect(state(page)).toHaveText(manual);
        // Mark only the left drawing. A 300px square at (0, 150) excludes the right one.
        await expect(button(page, "Place left eye")).toBeFocused();
        for (const [left, down] of [
          [6, -1],
          [4, -1],
          [5, -4],
          [5, 2],
        ] as const) {
          for (let i = 0; i < left; i++) await page.keyboard.press("Shift+ArrowLeft");
          for (let i = 0; i < Math.abs(down); i++)
            await page.keyboard.press(down < 0 ? "Shift+ArrowUp" : "Shift+ArrowDown");
          await page.keyboard.press("Enter");
        }
        await button(page, "Confirm four points").click();
        await expect(override).toHaveAccessibleDescription(/larger original/);
        expect(await page.evaluate(() => window.inference), label).toMatchObject({
          crops: i * 3 + 1,
          faces: "single",
          stopped: false,
        });
        await expect(page.getByText(/Another face/)).toHaveCount(0);
        await button(page, "Adjust framing").click();
        const crops = await page.evaluate(() => window.inference.crops);
        await page.locator("#zoom").press("Home");
        await expect(page.getByRole("alert")).toContainText("doesn’t fill");
        await expect(override).toHaveCount(0);
        expect(await page.evaluate(() => window.inference.crops)).toBe(crops);
        // Recenter the wider frame on the full original, now including both people.
        await page.locator("#horizontal").fill("-150");
        await expect(override).toHaveAccessibleDescription(/head measures/);
        expect(await page.evaluate(() => window.inference), label).toMatchObject({
          crops: crops + 1,
          faces: "multiple",
          stopped: false,
        });
        await expect(override).toHaveAccessibleDescription(/head measures.*Another face/);
        await expect(page.getByRole("button", { name: /^Use / })).toHaveCount(1);
        await override.click();
        await button(page, "Back to review").click();
        await expect(page.getByText(/selected despite warnings/)).toBeVisible();
        await button(page, "Adjust framing").click();
        await button(page, "Reset framing").click();
        await expect(override).toHaveAccessibleDescription(/larger original/);
        await expect(page.getByText(/Another face|selected despite warnings/)).toHaveCount(0);
      }
      expect(host.control.requests).toBe(requests);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  test("a final-crop timeout settles before approval and late warnings cannot change it", async ({
    page,
    context,
  }) => {
    const host = await serveBuild("/");
    const problems = await audit(
      context,
      `
      if (self.name === "landmarks") self.addEventListener("message", event => {
        if (!event.data.id) return;
        event.stopImmediatePropagation();
        if (event.data.original) self.postMessage({id:event.data.id,result:null});
      });`,
    );
    try {
      host.publish(first);
      await open(page, host.url);
      const requests = host.control.requests;
      await button(page, "Open drawing").click();
      await expect(state(page)).toHaveText(manual);
      await alignSquareChart(page);
      await page.waitForFunction(() => window.inference.crops === 1);
      await expect(page.getByText("Preparing crop…")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Use / })).toHaveCount(0);
      await expect(button(page, "Use this photo")).toHaveAccessibleDescription(
        /Unavailable: other faces/,
      );
      expect(await page.evaluate(() => window.inference.stopped)).toBe(true);
      await save(page);
      await page.evaluate(() => window.lateFaces());
      await button(page, "Back to review").click();
      await expect(page.getByText("Crop selected.", { exact: false })).toBeVisible();
      await expect(page.getByText(/Another face/)).toHaveCount(0);
      await expect(button(page, "Preview print sheet")).toHaveAccessibleDescription(
        /Unavailable: other faces/,
      );
      expect(host.control.requests).toBe(requests);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  test("the active landmark worker cannot fetch or import even on loopback", async ({
    context,
    page,
  }) => {
    const host = await serveBuild("/");
    const checkDenials = await probeLandmarks(context, host.url);
    try {
      host.publish(first);
      await open(page, host.url);
      const requests = host.control.requests;
      await button(page, "Open drawing").click();
      await checkDenials();
      expect(host.control.requests).toBe(requests);
    } finally {
      await host.stop();
    }
  });

  test("failed updates preserve the active model set until a complete replacement", async ({
    context,
    page,
  }) => {
    const host = await serveBuild("/");
    const problems = await audit(context);
    try {
      host.publish(first);
      await open(page, host.url);
      host.publish(next);
      host.control.corrupt = "mesh.onnx";
      await open(page, host.url);
      expect(host.control.corruptions).toBeGreaterThan(0);
      expect(await inspect(page, host.url, [first])).toEqual([]);
      host.control.corrupt = "";
      await open(page, host.url);
      await expect(page).toHaveTitle("Drawing A");
      expect(await inspect(page, host.url, [first, next])).toEqual([]);
      await host.stop();
      await page.close();
      const offline = await context.newPage();
      await open(offline, host.url);
      await expect(offline).toHaveTitle("Drawing B");
      expect(await inspect(offline, host.url, [next])).toEqual([]);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  test("evicting a waiting graph preserves the complete old editor and worker", async ({
    context,
    page,
  }) => {
    const host = await serveBuild("/picproper/");
    const problems = await audit(context);
    try {
      host.publish(first);
      await open(page, host.url);
      host.publish(next);
      await open(page, host.url);
      expect(await inspect(page, host.url, [first, next])).toEqual([]);
      expect(
        await page.evaluate(async (version) => {
          const cache = await window.inspectCache(`picproper:${location.pathname}:${version}`);
          return cache.delete("mesh.onnx");
        }, next.version),
      ).toBe(true);
      await host.stop();
      await page.close();
      const offline = await context.newPage();
      await open(offline, host.url);
      await expect(offline).toHaveTitle("Drawing A");
      await button(offline, "Open drawing").click();
      await expect(button(offline, "Place crown")).toBeFocused();
      expect(await inspect(offline, host.url, [first])).toEqual([]);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  test("only the open drawing gets suggestions; correction, reset and manual saves agree", async ({
    context,
    page,
  }) => {
    const host = await serveBuild("/picproper/", context);
    const problems = await audit(context);
    try {
      host.publish(first);
      await open(page, host.url);
      const requests = host.control.requests;
      await button(page, "Open batch").click();
      const firstPhoto = page.getByRole("button", { name: /Open Photo 1/ });
      await expect(firstPhoto).toBeEnabled();
      expect(await page.evaluate(() => window.inference.jobs)).toBe(0);
      await firstPhoto.click();
      await expect(button(page, "Place crown")).toBeFocused();
      await expect(page.locator("#instruction")).toHaveText("Top of the skull, not the hair.");
      await expect(button(page, "Confirm four points")).toBeDisabled();
      await expect(page.locator(".progress")).toContainText("3 of 4 placed");
      const result = await page.evaluate(() => window.inference.result);
      if (!result) throw new Error("Missing suggestion on positive control");
      const points = [
        ["Left eye", result.leftEye, 240, 240],
        ["Right eye", result.rightEye, 360, 240],
        ["Chin", result.chin, 300, 420],
      ] as const;
      for (const [label] of points) {
        await button(page, `${label} placed`).click();
        await page.keyboard.press("ArrowRight");
      }
      const correction = `${result.chin.x + 1} across, ${result.chin.y} down`;
      await expect(page.locator(".progress")).toContainText(correction);
      await button(page, "Reset points").click();
      await expect(button(page, "Place crown")).toBeFocused();
      await button(page, "Undo").click();
      await expect(page.locator(".progress")).toContainText(correction);
      await button(page, "Reset points").click();
      await button(page, "Gallery").click();
      await expect(page.getByRole("button", { name: /Open Photo 2/ })).toContainText("Not started");
      await firstPhoto.click();
      await expect(button(page, "Place crown")).toBeFocused();
      expect(await page.evaluate(() => window.inference.jobs)).toBe(1);
      // Correct the actual suggestions to the independent drawing reference
      // before comparing to a second, entirely manual alignment.
      for (const [label, { x, y }, targetX, targetY] of points) {
        await button(page, `${label} placed`).click();
        await expect(page.locator(".progress")).toContainText(`${x} across, ${y} down`);
        for (let i = 0; i < Math.abs(x - targetX); i++)
          await page.keyboard.press(x > targetX ? "ArrowLeft" : "ArrowRight");
        for (let i = 0; i < Math.abs(y - targetY); i++)
          await page.keyboard.press(y > targetY ? "ArrowUp" : "ArrowDown");
      }
      await button(page, "Crown not placed").click();
      for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+ArrowUp");
      await page.keyboard.press("Enter");
      await button(page, "Confirm four points").click();
      const assisted = await save(page);
      await button(page, "Start over").click();
      await expect(state(page)).toHaveText(manual);
      await button(page, "Open drawing").click();
      await alignSquareChart(page);
      const plain = await save(page);
      expect(assisted.equals(plain)).toBe(true);
      expect(host.control.requests).toBe(requests);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });

  for (const fault of [
    "startup",
    "inference",
    "failure",
    "ambiguous",
    "manual",
    "replacement",
    "exit",
  ]) {
    test(`${fault}: a failed or abandoned job cannot take over manual editing`, async ({
      page,
      context,
    }) => {
      const host = await serveBuild("/");
      const problems = await audit(
        context,
        `
        if (self.name === "landmarks") self.addEventListener("message", event => {
          if (!event.data.id && ${fault !== "startup"}) return;
          if (event.data.id && !event.data.original) return;
          event.stopImmediatePropagation();
          if (${fault === "failure"}) self.postMessage(null);
          if (${fault === "ambiguous"}) self.postMessage({id:event.data.id,result:null});
        });
      `,
      );
      try {
        host.publish(first);
        if (fault === "startup") {
          await page.goto(host.url);
          await expect(button(page, "Open drawing")).toBeDisabled();
          await expect(state(page)).toHaveText(manual, { timeout: 10000 });
        } else {
          await open(page, host.url);
        }
        const requests = host.control.requests;
        await button(page, "Open drawing").click();
        await expect(button(page, "Place left eye")).toBeFocused();
        if (fault === "manual") {
          await page.keyboard.press("Shift+ArrowLeft");
          await page.keyboard.press("Enter");
          await page.evaluate(() => window.staleReply());
          await expect(page.locator(".progress")).toContainText("1 of 4 placed");
          await button(page, "Reset points").click();
        } else if (fault === "replacement") {
          await button(page, "Open drawing").click();
          await expect(button(page, "Place left eye")).toBeFocused();
          await page.evaluate(() => window.staleReply());
        } else if (fault === "exit") {
          await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
          await button(page, "Open drawing").click();
        }
        await expect(state(page)).toHaveText(manual);
        expect(await page.evaluate(() => window.inference)).toMatchObject({
          jobs: fault === "startup" ? 0 : 1,
          stopped: fault !== "ambiguous",
          revoked: true,
        });
        await expect(page.locator(".progress")).toContainText("0 of 4 placed");
        await alignSquareChart(page);
        await expect(button(page, "Use this photo")).toBeEnabled();
        expect(host.control.requests).toBe(requests);
        expect(problems).toEqual([]);
      } finally {
        await host.stop();
      }
    });
  }
}
