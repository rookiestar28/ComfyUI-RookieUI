import { expect, test } from "@playwright/test";

const WB = "#rookieui-txt2img-workbench";

// The test page carries the host's base rules. They are switched off here: the shell has to hold on its own.
async function openShellWithoutHostRules(page) {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator("link[data-host-base]").evaluate((node) => {
    node.disabled = true;
  });
}

const fontOf = (locator) => locator.evaluate((node) => getComputedStyle(node).fontFamily);

test("host rules: the shell hides what is hidden, keeps its font and sizes controls by their border", async ({ page }) => {
  await openShellWithoutHostRules(page);
  await page.locator(`${WB}-toggle`).click();
  await expect(page.locator(`${WB}-body`)).toBeVisible();

  await expect(page.locator(`${WB}-history-pane`)).toBeHidden();
  expect(await fontOf(page.locator(`${WB}-capture`))).toBe(await fontOf(page.locator(".rookieui-shell").first()));
  const select = await page.locator("#rookieui-preset").boundingBox();
  expect(Math.abs(select.height - 32)).toBeLessThanOrEqual(1);
});
