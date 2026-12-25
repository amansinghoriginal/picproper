import { expect, type Locator, type Page, test } from "@playwright/test";

export async function tab(page: Page, reverse = false) {
  // Safari on macOS uses Option-Tab to include buttons in the focus order.
  const option = process.platform === "darwin" && test.info().project.use.browserName === "webkit";
  const key = option ? "Alt+Tab" : "Tab";
  await page.keyboard.press(reverse ? `Shift+${key}` : key);
}

export async function tabTo(page: Page, control: Locator) {
  await expect(control).toBeVisible();
  for (let i = 0; i < 24; i++) {
    await tab(page);
    if (await control.evaluate((element) => element === document.activeElement)) {
      await expect(control).toBeInViewport();
      return;
    }
  }
  throw new Error(`Control not reachable by Tab: ${control}`);
}

export async function enlargeText(page: Page) {
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
    const sheet = document.styleSheets[0];
    if (!sheet) throw new Error("Missing styles");
    sheet.insertRule(
      "* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important }",
    );
    sheet.insertRule("p { margin-bottom: 2em !important }");
  });
}

export async function checkLayout(page: Page) {
  // The root can include a reserved scrollbar gutter that the body cannot use.
  const root = page.locator("html");
  expect(await root.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  const scope = (await page.getByRole("dialog").count())
    ? page.getByRole("dialog")
    : page.locator("body");
  expect(await scope.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  const controls = scope.locator("button, input, select, summary, a");
  expect(
    await controls.evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        const box = node.getBoundingClientRect();
        if (!box.width && !box.height) return [];
        if (
          box.width < 44 ||
          box.height < 44 ||
          box.left < -1 ||
          box.right > document.documentElement.clientWidth + 1 ||
          node.scrollWidth > node.clientWidth + 2 ||
          node.scrollHeight > node.clientHeight + 2
        )
          return [node.getAttribute("aria-label") ?? node.textContent];
        return [];
      }),
    ),
  ).toEqual([]);
}
