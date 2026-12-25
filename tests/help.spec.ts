import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";
import { photoTips, usPassportPrint, warningText } from "../src/profiles/usPassportPrint";
import { png } from "./charts";
import { serveBuild } from "./offlineServer";
import { alignSquareChart } from "./printTest";
import { openPrivate, root, subpath } from "./privacy";
import { mark, style } from "./staticFiles";

const pages = ["Help", "Privacy", "About"];
const { checkedOn, sources, onlineRenewal, preferences } = usPassportPrint;

async function expand(container: Locator) {
  for (const summary of await container.locator("summary").all()) {
    await summary.press("Enter");
  }
}

async function checkHelp(container: Locator) {
  await expect(container).toContainText(
    "original, unedited digital photo, not a PicProper download",
  );
  for (const tip of [...Object.values(photoTips), ...Object.values(warningText)])
    await expect(container).toContainText(tip);
  const covering = container.getByText(/one color with no patterns or visible holes/);
  await expect(covering).toBeVisible();
  await expect(covering).toContainText(
    "neither the covering nor its shadow hides any part of the face",
  );
  await expect(container).toContainText("1 to 1⅜ inches");
  await expect(container).toContainText("600 × 600 pixel");
  await expect(container).toContainText("4 × 6 inch");
  await expect(container).toContainText("exactly one inch");
  await expect(container).toContainText("2 × 2 inches");
  await expect(container.locator("time")).toHaveText(checkedOn);
  const links = container.locator('a[href*="state.gov/"]');
  expect(
    await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
  ).toEqual([...sources, onlineRenewal, preferences.eyeHeightFromBottom.source]);
}

async function checkSource(container: Locator) {
  await expect(container).toContainText("GPL-3.0-only");
  await expect(container.getByRole("link", { name: "amantalks.com" })).toHaveAttribute(
    "href",
    "https://amantalks.com/",
  );
  if (existsSync(".git")) {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const source = container.getByRole("link", { name: new RegExp(head.slice(0, 12)) });
    await expect(source).toHaveAttribute(
      "href",
      `https://github.com/amansinghoriginal/picproper/tree/${head}`,
    );
  }
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 568 } });
  for (const url of [root, subpath]) {
    test(`read all three pages at ${new URL(url).pathname} without starting the editor`, async ({
      page,
      context,
    }) => {
      await page.goto(url);
      await expect(page.getByText(/editor needs JavaScript/)).toBeVisible();
      const allowed = [style, mark, "help.html", "privacy.html", "about.html"];
      let unexpected = 0;
      await context.route("**/*", (route) => {
        if (allowed.some((path) => route.request().url() === url + path)) return route.continue();
        unexpected++;
        return route.abort();
      });
      for (const name of pages) {
        await page.getByRole("navigation").getByRole("link", { name }).click();
        await expect(page).toHaveURL(`${url}${name.toLowerCase()}.html`);
        await expect(page).toHaveTitle(`${name} · PicProper`);
        await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
        await expect(page.locator('nav [aria-current="page"]')).toHaveText(name);
        await expect(page.locator("script, link:not([rel=stylesheet], [rel=icon])")).toHaveCount(0);
        await expect(page.locator("meta[http-equiv=x-dns-prefetch-control]")).toHaveAttribute(
          "content",
          "off",
        );
        await expect(page.locator('a[target="_blank"]:not([rel~=noreferrer])')).toHaveCount(0);
        const main = page.getByRole("main");
        await expand(main);
        if (name === "Help") await checkHelp(main);
        if (name === "Privacy") {
          await expect(main.getByText(/remote browser/)).toBeVisible();
          await expect(main.getByText(/file provider/)).toContainText("sync");
          await expect(main.getByText(/service worker/)).toBeVisible();
        }
        if (name === "About") {
          await checkSource(main);
          const files = ["LICENSE", "dist/THIRD-PARTY-NOTICES.md", "dist/ROLLDOWN-NOTICE.txt"];
          expect(await main.locator("pre").allTextContents()).toEqual(
            files.map((file) => readFileSync(file, "utf8")),
          );
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      }
      expect(unexpected).toBe(0);
      await expect(page.getByRole("link", { name: /Open the editor/ })).toHaveAttribute(
        "href",
        "./",
      );
    });
  }
});

test("prepared pages and licenses reopen with the host stopped", async ({ page }) => {
  const host = await serveBuild("/picproper/");
  try {
    await page.goto(host.url);
    await expect(page.locator("dialog [aria-live]")).toContainText("Ready to reopen offline");
    await host.stop();
    for (const name of pages) {
      const response = await page.goto(`${host.url}${name.toLowerCase()}.html`);
      expect(response?.ok()).toBe(true);
      const main = page.getByRole("main");
      await expand(main);
      await expect(main.getByRole("heading", { level: 1, name })).toBeVisible();
      await expect(main).toHaveCSS("overflow-wrap", "anywhere");
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(result.violations).toEqual([]);
    }
  } finally {
    await host.stop();
  }
});

test("Help and About work in the offline editor without requests or losing points", async ({
  context,
}) => {
  const { page, check, close } = await openPrivate(context, subpath, true);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator("input[type=file]").setInputFiles(png(1, 600, 600));
  await alignSquareChart(page);
  const help = page.getByRole("button", { name: "Help" });
  await help.click();
  const dialog = page.getByRole("dialog", { name: "Help" });
  await expect(dialog.getByRole("heading", { name: "Help" })).toBeFocused();
  await expand(dialog);
  await checkHelp(dialog);
  await checkSource(dialog);
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await check();
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
  await page.getByRole("button", { name: "Use this photo" }).click();
  await expect(page.getByRole("button", { name: "Save PNG" })).toBeEnabled();
  await close();
});
