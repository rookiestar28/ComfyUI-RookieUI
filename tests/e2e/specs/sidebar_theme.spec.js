const { test, expect } = require("@playwright/test");

// ComfyUI writes its palette's theme to the root element's own style. The system is set to the other one, so that a
// sidebar which only asks the system fails here.
test("the sidebar is dark in a dark ComfyUI on a light system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.route(/test-harness\.html/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<html lang="en">', '<html lang="en" style="color-scheme: dark">');
    await route.fulfill({ response, body });
  });
  await page.goto("test-harness.html");

  const shell = page.locator("#mock-sidebar-tabs");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await expect(shell).toHaveAttribute("data-theme", "dark");
  const background = await shell.evaluate((node) => getComputedStyle(node).backgroundColor);
  const channels = background.match(/[\d.]+/g).slice(0, 3).map(Number);
  expect(Math.max(...channels), background).toBeLessThan(80);
});
