import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const root = "http://127.0.0.1:4173/";
const subpath = "http://127.0.0.1:4174/picproper/";

test.use({ hasTouch: true });

for (const url of [root, subpath]) {
  test(`welcome at ${new URL(url).pathname} works with touch and keyboard`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await expect(page.getByText("PicProper", { exact: true })).toBeVisible();
    const logo = page.locator("header img");
    await expect(logo).toHaveAttribute("src", /\/assets\/mark-[\w-]+\.svg$/);
    await logo.evaluate((image: HTMLImageElement) => image.decode());
    await expect(
      page.getByRole("heading", { name: "Passport photos, made simple." }),
    ).toBeVisible();
    const group = page.getByRole("group", { name: "Who’s in the photo?" });
    const adult = group.getByRole("radio", { name: "Adult" });
    const child = group.getByRole("radio", { name: "Child" });
    const baby = group.getByRole("radio", { name: "Baby" });
    const privacy = page.getByText("No uploads or accounts needed.", { exact: true });
    await expect(privacy.locator("svg")).toBeVisible();
    await expect(adult).toBeChecked();
    const tip = page.getByRole("status");
    await expect(tip).toContainText("neutral expression");

    for (const radio of [adult, child, baby]) {
      const box = await radio.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await baby.tap();
    await expect(baby).toBeChecked();
    await expect(tip).toContainText("Closed eyes");
    await expect(adult).not.toBeChecked();

    for (const width of [320, 760, 761, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(privacy).toBeVisible();
      const boundary = await privacy.evaluate((node) => {
        const link = node.nextElementSibling?.getBoundingClientRect();
        return link && node.getBoundingClientRect().right <= link.left && link.right <= innerWidth;
      });
      expect(boundary).toBe(true);
      await expect(group).toBeInViewport();
      await expect(baby).toBeChecked();
    }

    await expect(page.getByRole("heading")).toBeInViewport();
    await baby.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(child).toBeFocused();
    await expect(child).toBeChecked();
    await expect(tip).toContainText("no one else");
    await page.keyboard.press("ArrowLeft");
    await expect(adult).toBeChecked();
    await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/amansinghoriginal/picproper",
    );
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(result.violations).toEqual([]);
  });
}

test("choice works offline and is not restored on reload", async ({ page, context }) => {
  await page.goto(root);
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
  await context.setOffline(true);
  await page.getByRole("radio", { name: "Baby" }).check();
  await expect(page.getByRole("status")).toContainText("Closed eyes");
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(await context.cookies()).toEqual([]);
  await expect(page).toHaveURL(root);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
});

test("Privacy starts at the heading on every open, even after scrolling to Close", async ({
  page,
}) => {
  await page.goto(root);
  const privacy = page.getByRole("button", { name: /Privacy: No uploads/ });
  const dialog = page.getByRole("dialog", { name: "Privacy" });
  const heading = dialog.getByRole("heading", { name: "Privacy" });
  const close = dialog.getByRole("button", { name: "Close" });
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const useEscape of [false, true]) {
      await privacy.tap();
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport({ ratio: 1 });
      expect(await dialog.evaluate((node) => node.scrollTop)).toBe(0);
      await close.focus();
      await expect(close).toBeInViewport();
      expect(await dialog.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
      if (useEscape) await page.keyboard.press("Escape");
      else await close.tap();
      await expect(dialog).toBeHidden();
      await expect(privacy).toBeFocused();
    }
  }
});

test("a late offline status keeps the focused Privacy control in view", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(root);
  await expect(page.getByRole("button", { name: "Choose a photo" })).toBeEnabled();
  const release = await page.evaluateHandle(() => {
    document.documentElement.style.fontSize = "125%";
    const workers = navigator.serviceWorker;
    const get = workers.getRegistration.bind(workers);
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    workers.getRegistration = async (...args) => {
      await gate;
      return get(...args);
    };
    return resume;
  });
  await page.getByRole("button", { name: /Privacy: No uploads/ }).tap();
  const dialog = page.getByRole("dialog", { name: "Privacy" });
  const status = dialog.locator("[aria-live]");
  const close = dialog.getByRole("button", { name: "Close" });
  await expect(status).toHaveText("Checking offline access…");
  await close.focus();
  await expect(close).toBeInViewport({ ratio: 1 });
  await release.evaluate((resume) => resume());
  await expect(status).toContainText("Ready to reopen offline");
  await expect(close).toBeFocused();
  await expect(close).toBeInViewport({ ratio: 1 });
});
