import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { checkLayout } from "../accessibility";
import { marker } from "../charts";
import { drawings, samples } from "../landmarks/build";
import { audit, probeLandmarks } from "../landmarks/journeys";
import { serveBuild } from "../offlineServer";
import { alignSquareChart, stallDecode } from "../printTest";
import { inspect } from "../privacy";
import { readPrintJpeg } from "../readPrintJpeg";
import { readPrintPng } from "../readPrintPng";
import { current } from "../staticFiles";

let rendered: Awaited<ReturnType<typeof drawings>>;
test.beforeAll(async ({ browser }) => {
  rendered = await drawings(browser);
});

function input(index = 1) {
  const sample = rendered[index];
  if (!sample?.png) throw new Error("Missing synthetic input");
  return {
    name: `${marker}.png`,
    mimeType: "image/png",
    buffer: Buffer.from(sample.png, "base64"),
  };
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const instruction = (page: Page) => page.locator("#instruction");
const crown =
  "Check the suggested eyes and chin. Mark the crown at the top of the skull, not the hair.";

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator("header .alpha")).toHaveText("Alpha");
  await expect(button(page, "Choose a photo")).toBeEnabled({ timeout: 25000 });
}

async function choose(page: Page, indices = [1]) {
  const picker = page.waitForEvent("filechooser");
  await button(page, "Choose a photo").tap();
  await (await picker).setFiles(indices.map(input));
}

async function checkAbout(root: Locator) {
  await expect(root.getByText(/^PicProper · v0\.1\.0-alpha\.1 ·/)).toBeVisible();
  await expect(
    root.getByRole("link", { name: /^(Source code|Base source|Source repository)/ }),
  ).toBeVisible();
  await root.getByText("GNU General Public License · version 3", { exact: true }).tap();
  await root.getByText("Third-party notices", { exact: true }).tap();
  const texts = root.locator("pre");
  await expect(texts.nth(1)).toContainText("Google MediaPipe Face Landmarker float16 v1");
  await expect(texts.nth(1)).toContainText("Microsoft ONNX Runtime Web 1.31.1");
  for (const [index, path] of [
    "LICENSE",
    "dist-alpha/THIRD-PARTY-NOTICES.md",
    "dist-alpha/ROLLDOWN-NOTICE.txt",
  ].entries()) {
    const block = texts.nth(index);
    await expect(block).toBeVisible();
    expect((await block.textContent()) === readFileSync(path, "utf8"), path).toBe(true);
  }
}

async function downloads(page: Page) {
  await button(page, "Use this photo").click();
  await page.getByRole("radio", { name: "Individual" }).check();
  async function save(format: "PNG" | "JPEG") {
    const pending = page.waitForEvent("download");
    await button(page, `Save ${format}`).tap();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(`picproper-2x2-1.${format === "PNG" ? "png" : "jpg"}`);
    const bytes = await readFile(await file.path());
    expect(bytes.includes(marker)).toBe(false);
    return format === "PNG" ? readPrintPng(bytes, 600, 600) : readPrintJpeg(bytes, 600, 600);
  }
  const png = await save("PNG");
  await page.getByRole("combobox", { name: "File format" }).selectOption("JPEG");
  return { png, jpeg: await save("JPEG") };
}

test("only the pinned candidates, bundled worker and regular app are served", () => {
  const files = readdirSync("dist-alpha", { recursive: true, encoding: "utf8" });
  expect(files.sort()).toEqual(
    [
      ...current.staticFiles.keys(),
      "assets",
      "sw.js",
      "THIRD-PARTY-NOTICES.md",
      "ROLLDOWN-NOTICE.txt",
    ].sort(),
  );
  const { candidate } = JSON.parse(readFileSync("tools/models/assets.json", "utf8"));
  for (const name of files) {
    if (name.endsWith(".html"))
      expect(readFileSync(`dist-alpha/${name}`, "utf8")).toContain(
        'name="robots" content="noindex"',
      );
    if (name.endsWith(".onnx") || name.endsWith(".wasm"))
      expect(
        createHash("sha256")
          .update(readFileSync(`dist-alpha/${name}`))
          .digest("hex"),
      ).toBe(candidate[name]);
  }
  expect(readFileSync(`dist-alpha/${current.script}`, "utf8")).not.toMatch(
    /Synthetic drawings only|Another face may be visible|Retake against|Retake in soft/,
  );
  expect(readFileSync("dist-alpha/about.html", "utf8")).toContain("v0.1.0-alpha.1");
  expect(readFileSync("dist-alpha/help.html", "utf8")).toContain("suggestions can be wrong");
});

test("regular picker, disconnected reload and 26 pinned-model decisions", async ({
  context,
  page,
}) => {
  const host = await serveBuild("/picproper/", context);
  const problems = await audit(context);
  try {
    await open(page, host.url);
    await button(page, "Privacy: No uploads or accounts needed.").click();
    await expect(page.getByRole("dialog")).toContainText("Ready to reopen offline");
    expect(await inspect(page, host.url)).toEqual([]);
    await page.close();
    await host.stop();
    const offline = await context.newPage();
    await open(offline, host.url);
    expect(await offline.evaluate(() => window.inference)).toMatchObject({
      jobs: 0,
      revoked: true,
    });
    for (const [i, sample] of samples.entries()) {
      await offline.locator("input[type=file]").setInputFiles(input(i));
      await offline.waitForFunction((n) => window.inference.replies === n, i + 1);
      const positive = !!sample.suggestion;
      await expect(instruction(offline)).toContainText(positive ? crown : "No suggestions");
      await expect(button(offline, positive ? "Place crown" : "Place left eye")).toBeFocused();
      await expect(offline.locator(".progress")).toContainText(`${positive ? 3 : 0} of 4 placed`);
      await expect(button(offline, "Confirm four points")).toBeDisabled();
    }
    expect(await offline.evaluate(() => window.inference)).toMatchObject({ jobs: 26, crops: 0 });
    expect(await inspect(offline, host.url)).toEqual([]);
    expect(problems).toEqual([]);
  } finally {
    await host.stop();
  }
});

for (const width of [320, 1280]) {
  test(`alpha guidance and long notices keep Close accessible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 800 });
    const host = await serveBuild("/");
    try {
      await page.goto(`${host.url}about.html`);
      await checkAbout(page.getByRole("main"));
      await open(page, host.url);
      const requests = host.control.requests;
      await choose(page);
      await expect(instruction(page)).toHaveText(crown);
      for (const name of ["Help", "Privacy", "Help"]) {
        const trigger = button(page, name);
        await trigger.tap();
        const dialog = page.getByRole("dialog", { name });
        const body = dialog.getByRole("region", { name });
        const close = button(page, "Close");
        await expect(dialog.getByRole("heading", { name, exact: true })).toBeFocused();
        expect(await body.evaluate((node) => node.scrollTop)).toBe(0);
        if (name === "Help") {
          await body.getByText("2. Place four points", { exact: true }).tap();
          await expect(body.getByText(/These suggestions can be wrong/)).toBeVisible();
          await body.getByText("About PicProper", { exact: true }).tap();
          await checkAbout(body);
        } else {
          await expect(body).toContainText("models for eye and chin suggestions");
          await expect(body).toContainText("Ready to reopen offline");
          for (const summary of await body.locator("summary").all()) await summary.tap();
        }
        const before = await close.boundingBox();
        await body.evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
        expect(await body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
        await expect(close).toBeInViewport({ ratio: 1 });
        expect(await close.boundingBox()).toEqual(before);
        await close.tap();
        await expect(trigger).toBeFocused();
      }
      await expect(instruction(page)).toHaveText(crown);
      expect(host.control.requests).toBe(requests);
    } finally {
      await host.stop();
    }
  });

  test(`correct and confirm at ${width}px; missing model gives identical manual prints`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 800 });
    const host = await serveBuild("/");
    const fallback = await serveBuild("/");
    fallback.control.unavailable = "mesh.onnx";
    try {
      await open(page, host.url);
      const requests = host.control.requests;
      await choose(page);
      await expect(instruction(page)).toHaveText(crown);
      await expect(instruction(page)).toBeInViewport();
      await checkLayout(page);
      const replacement = await stallDecode(page, true);
      await page.locator("input[type=file]").setInputFiles(input(2));
      await expect(button(page, "Cancel")).toBeVisible();
      await button(page, "Chin placed").tap();
      await page.keyboard.press("ArrowRight");
      await replacement.evaluate((gate) => gate.release());
      await expect(page.getByText("Your previous photo is still open.")).toBeVisible();
      await button(page, "Reset points").tap();
      await expect(button(page, "Place crown")).toBeFocused();
      await button(page, "Undo").tap();
      await expect(button(page, "Place chin")).toBeFocused();
      await button(page, "Reset points").tap();
      // Correct each point to the calibration drawing's independent reference.
      for (const [name, x, y] of [
        ["Left eye", 240, 240],
        ["Right eye", 360, 240],
        ["Chin", 300, 420],
      ] as const) {
        await button(page, `${name} placed`).tap();
        const text = await page.locator(".progress").innerText();
        const point = /(\d+) across, (\d+) down/.exec(text);
        if (!point) throw new Error("Missing position");
        const dx = x - Number(point[1]);
        const dy = y - Number(point[2]);
        for (let i = 0; i < Math.abs(dx); i++)
          await page.keyboard.press(dx > 0 ? "ArrowRight" : "ArrowLeft");
        for (let i = 0; i < Math.abs(dy); i++)
          await page.keyboard.press(dy > 0 ? "ArrowDown" : "ArrowUp");
        await expect(page.locator(".progress")).toContainText(`${x} across, ${y} down`);
      }
      await button(page, "Crown not placed").tap();
      for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+ArrowUp");
      await page.keyboard.press("Enter");
      await button(page, "Confirm four points").tap();
      await button(page, "Adjust framing").tap();
      await button(page, "Move right").tap();
      await expect(page.locator("#crop-feedback[role=alert]")).toContainText(
        "doesn’t fill the square",
      );
      await expect(button(page, "Use this photo")).toHaveCount(0);
      const draft = page.getByRole("img", { name: /Editing preview/ }).locator("canvas");
      await expect(draft).toBeVisible();
      expect(
        await draft.evaluate((node: HTMLCanvasElement) => {
          const ctx = node.getContext("2d");
          return [1, 300].map((x) => ctx?.getImageData(x, 300, 1, 1).data[3]);
        }),
      ).toEqual([0, 255]);
      await button(page, "Reset framing").tap();
      const assisted = await downloads(page);
      expect(host.control.requests).toBe(requests);
      await open(page, fallback.url);
      expect(fallback.control.failures).toBeGreaterThan(0);
      const baseline = fallback.control.requests;
      await choose(page);
      await expect(instruction(page)).toContainText("No suggestions");
      await alignSquareChart(page);
      const manual = await downloads(page);
      expect(manual.png.equals(assisted.png)).toBe(true);
      expect(manual.jpeg.equals(assisted.jpeg)).toBe(true);
      expect(fallback.control.requests).toBe(baseline);
    } finally {
      await host.stop();
      await fallback.stop();
    }
  });
}

test("samples stay manual; batch, changing guidance and start over reuse only the ready worker", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/", context);
  const problems = await audit(context);
  try {
    await open(page, host.url);
    const requests = host.control.requests;
    await button(page, "Try 3 samples").click();
    await button(page, "Continue with photo 1").click();
    await expect(page.locator("input[type=file]")).toHaveCount(0);
    await expect(page.locator(".progress")).toContainText("0 of 4 placed");
    await button(page, "Exit demo").click();
    await choose(page, [1, 4]);
    await page.getByRole("radio", { name: "Child" }).check();
    expect(await page.evaluate(() => window.inference.jobs)).toBe(0);
    await button(page, "Continue with photo 1").click();
    await expect(instruction(page)).toHaveText(crown);
    await button(page, "Skip photo").click();
    await expect(instruction(page)).toContainText("No suggestions");
    await alignSquareChart(page);
    await expect(button(page, "Use this photo")).toBeEnabled();
    await page.getByRole("button", { name: /All photos/ }).click();
    await page.getByRole("button", { name: /Open photo 1/i }).click();
    await expect(instruction(page)).toHaveText(crown);
    expect(await page.evaluate(() => window.inference)).toMatchObject({ jobs: 2, crops: 0 });
    await button(page, "Start over · Remove all photos").click();
    await choose(page);
    await expect(instruction(page)).toHaveText(crown);
    expect(await page.evaluate(() => window.inference)).toMatchObject({ jobs: 3, stopped: false });
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    expect(await page.evaluate(() => window.inference.stopped)).toBe(true);
    await expect(button(page, "Choose a photo")).toBeEnabled();
    expect(host.control.requests).toBe(requests);
    expect(await inspect(page, host.url)).toEqual([]);
    expect(problems).toEqual([]);
  } finally {
    await host.stop();
  }
});

for (const action of [
  "aim",
  "stationary tap",
  "cancel replacement",
  "failed replacement",
  "skip",
  "reset",
  "timeout",
]) {
  test(`late result cannot take over after ${action}`, async ({ page, context }) => {
    const host = await serveBuild("/");
    const problems = await audit(
      context,
      `
      if (self.name === "landmarks") self.addEventListener("message", event => {
        if (event.data.id === 1) event.stopImmediatePropagation();
      });`,
    );
    try {
      if (action === "stationary tap") await page.setViewportSize({ width: 540, height: 730 });
      await open(page, host.url);
      const requests = host.control.requests;
      await choose(page, action === "skip" ? [1, 2, 4] : [1]);
      if (action === "skip") await button(page, "Continue with photo 1").click();
      await expect(instruction(page)).toContainText("Finding eyes");
      if (action === "aim") await page.keyboard.press("ArrowLeft");
      if (action === "stationary tap") {
        const board = button(page, "Place left eye");
        const before = await board.boundingBox();
        if (!before) throw new Error("Missing alignment surface");
        await page.mouse.move(before.x + before.width * 0.4, before.y + before.height * 0.4);
        await page.mouse.down();
        await expect(instruction(page)).toContainText("No suggestions");
        expect(await board.boundingBox()).toEqual(before);
      }
      if (action === "cancel replacement" || action === "failed replacement") {
        const replacement = await stallDecode(page, action === "failed replacement");
        await page.locator("input[type=file]").setInputFiles(input(2));
        await expect(button(page, "Cancel")).toBeVisible();
        await button(page, "Place left eye").press("ArrowLeft");
        if (action === "cancel replacement") await button(page, "Cancel").click();
        else await page.keyboard.press("Enter");
        await replacement.evaluate((gate) => gate.release());
        if (action === "failed replacement") {
          await expect(page.getByText("Your previous photo is still open.")).toBeVisible();
          await button(page, "Undo").click();
        }
      }
      if (action === "skip") {
        await button(page, "Skip photo").click();
        await button(page, "Skip photo").click();
      }
      if (action === "reset") {
        await button(page, "Remove photo and start over").click();
        await choose(page, [4]);
        await expect(instruction(page)).toContainText("Finding eyes");
      }
      if (action === "timeout") await expect(instruction(page)).toContainText("No suggestions");
      await page.evaluate(() => window.staleReply());
      await expect(instruction(page)).toContainText("No suggestions");
      await expect(page.locator(".progress")).toContainText("0 of 4 placed");
      if (action === "stationary tap") {
        await page.mouse.up();
        await button(page, "Left eye placed").click();
        const point = /(\d+) across, (\d+) down/.exec(await page.locator(".progress").innerText());
        if (!point) throw new Error("Missing position");
        for (const coordinate of point.slice(1))
          expect(Math.abs(Number(coordinate) - 240)).toBeLessThanOrEqual(2);
      } else if (action === "aim" || action === "cancel replacement") {
        await button(page, "Place left eye").press("Enter");
        await button(page, "Left eye placed").click();
        await expect(page.locator(".progress")).toContainText("299 across, 300 down");
      } else await alignSquareChart(page);
      expect(await page.evaluate(() => window.inference.jobs)).toBe(
        action === "skip" || action === "reset" ? 2 : 1,
      );
      expect(host.control.requests).toBe(requests);
      expect(problems).toEqual([]);
    } finally {
      await host.stop();
    }
  });
}

test("changed worker fails closed even after a successful cache handshake", async ({
  page,
  context,
}) => {
  const host = await serveBuild("/");
  const problems = await audit(context);
  await context.addInitScript(() => {
    const match = caches.match.bind(caches);
    caches.match = (path, options) =>
      path === "landmarks.js" ? Promise.resolve(new Response("changed")) : match(path, options);
  });
  try {
    await open(page, host.url);
    expect(await inspect(page, host.url)).toEqual([]);
    const requests = host.control.requests;
    await choose(page);
    await expect(instruction(page)).toContainText("No suggestions");
    await alignSquareChart(page);
    await expect(button(page, "Use this photo")).toBeEnabled();
    expect(await page.evaluate(() => window.inference.jobs)).toBe(0);
    expect(host.control.requests).toBe(requests);
    expect(problems).toEqual([]);
  } finally {
    await host.stop();
  }
});

test("a reply containing a crown cannot supply any marks", async ({ context, page }) => {
  const host = await serveBuild("/");
  await audit(
    context,
    `
    if (self.name === "landmarks") self.addEventListener("message", event => {
      if (!event.data.id) return;
      event.stopImmediatePropagation();
      self.postMessage({id:event.data.id,result:{
        leftEye:{x:240,y:240},rightEye:{x:360,y:240},chin:{x:300,y:420},crown:{x:300,y:60}
      }});
    });`,
  );
  try {
    await open(page, host.url);
    await choose(page);
    await expect(instruction(page)).toContainText("No suggestions");
    await expect(page.locator(".progress")).toContainText("0 of 4 placed");
    expect(await page.evaluate(() => window.inference.stopped)).toBe(true);
  } finally {
    await host.stop();
  }
});

test("the alpha landmark worker cannot fetch or import even on loopback", async ({
  context,
  page,
}) => {
  const host = await serveBuild("/");
  const checkDenials = await probeLandmarks(context, host.url);
  try {
    await open(page, host.url);
    const requests = host.control.requests;
    await choose(page);
    await checkDenials();
    expect(host.control.requests).toBe(requests);
  } finally {
    await host.stop();
  }
});
