import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { chromium } from "@playwright/test";

const [dir, files, identity] = process.argv.slice(2);
const { version, source, commit, script, profile, model } = JSON.parse(identity);
const origin = "https://alpha.invalid/";
const assets = new Map(Object.entries(JSON.parse(files)));

async function about(root) {
  const title = root.locator(":scope > p").first();
  const link = root.getByRole("link", {
    name: `Source code · ${commit.slice(0, 12)}`,
    exact: true,
  });
  return (
    (await title.isVisible()) &&
    (await title.innerText()) ===
      `PicProper · ${version} · U.S. print profile ${profile.revision}` &&
    (await link.isVisible()) &&
    (await link.getAttribute("href")) === source
  );
}

async function inspect(browser) {
  const context = await browser.newContext({ serviceWorkers: "block", offline: true });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  await context.route("**/*", (route) => {
    const url = route.request().url();
    const path = url.slice(origin.length);
    if (!url.startsWith(origin) || !assets.has(path)) return route.abort();
    return route.fulfill({ contentType: assets.get(path), body: readFileSync(join(dir, path)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  for (const path of assets.keys()) {
    if (!path.endsWith(".html")) continue;
    const active = await page.evaluate(
      (html) => {
        const doc = new DOMParser().parseFromString(html, "text/html");
        const tags = doc.head.querySelectorAll(':scope > meta[name="robots" i]');
        return tags.length === 1 && tags[0].content === "noindex";
      },
      readFileSync(join(dir, path), "utf8"),
    );
    if (!active) return "Expected noindex on every alpha page";
  }
  await page.goto(`${origin}about.html`);
  if (!(await about(page.getByRole("main")))) return "Wrong About version or source";

  // Observe the actual editor-to-worker contract, then decline cache preparation.
  // No real service worker, model execution, input files or network are needed.
  await page.addInitScript(() => {
    window.preparations = [];
    const controller = {
      scriptURL: new URL("sw.js", location.href).href,
      state: "activated",
      postMessage({ action, script, profile, model }, [reply]) {
        if (action === "prepare") window.preparations.push({ script, profile, model });
        reply.postMessage(false);
      },
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: { controller, getRegistration: async (scope) => ({ scope }) },
    });
  });
  await page.goto(`${origin}index.html`);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const summary = page.getByRole("dialog").getByText("About PicProper", { exact: true });
  await summary.click();
  if (!(await about(summary.locator("..")))) return "Editor version or source mismatch";
  await page.waitForFunction(() => window.preparations.length);
  const actual = await page.evaluate(() => window.preparations);
  if (!isDeepStrictEqual(actual, [{ script: origin + script, profile, model }]))
    return "Editor model, script or profile mismatch";
  return "OK";
}

const browser = await chromium.launch();
try {
  console.log(await inspect(browser));
} finally {
  await browser.close();
}
