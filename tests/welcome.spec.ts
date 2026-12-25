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
    await expect(
      page.getByRole("heading", { name: "Passport photos, made simple." }),
    ).toBeVisible();
    const group = page.getByRole("group", { name: "Who’s in the photo?" });
    const adult = group.getByRole("radio", { name: "Adult" });
    const child = group.getByRole("radio", { name: "Child" });
    const baby = group.getByRole("radio", { name: "Baby" });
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

test("only local startup assets, no traffic on selection, idle or exit", async ({ context }) => {
  test.setTimeout(90_000);
  const unexpected: string[] = [];
  const startupAsset = /^assets\/(index-[\w-]+\.(css|js)|mark-[\w-]+\.svg)$/;
  let starting = true;
  context.on("request", (request) => {
    const url = request.url();
    const allowed = [root, subpath].some(
      (base) => url === base || (url.startsWith(base) && startupAsset.test(url.slice(base.length))),
    );
    if (!starting || request.method() !== "GET" || !allowed) unexpected.push(url);
  });
  await context.route("**/*", (route) =>
    [root, subpath].some((base) => route.request().url().startsWith(base))
      ? route.continue()
      : route.abort(),
  );
  await context.routeWebSocket("**/*", (socket) => {
    unexpected.push(socket.url());
    return socket.close();
  });
  context.on("requestfailed", (request) => unexpected.push(request.url()));
  context.on("console", (message) => unexpected.push(message.type()));
  const pages = [];
  for (const url of [root, subpath]) {
    const page = await context.newPage();
    pages.push(page);
    page.on("pageerror", (error) => unexpected.push(error.message));
    await page.goto(url);
    await expect(page.getByRole("radio", { name: "Adult" })).toBeChecked();
  }
  starting = false;
  for (const page of pages) {
    await page.getByRole("radio", { name: "Child" }).check();
    await expect(page.getByRole("status")).toContainText("no one else");
  }
  expect(unexpected).toEqual([]);
  // Observe real elapsed time: delayed reporting can start after one minute.
  await new Promise((resolve) => setTimeout(resolve, 61_000));
  for (const page of pages) await page.goto("about:blank");
  expect(unexpected).toEqual([]);
});
