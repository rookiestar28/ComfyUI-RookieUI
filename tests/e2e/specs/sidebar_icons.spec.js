import { expect, test } from "@playwright/test";

async function openShell(page) {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
}

// Every button without text, not only those that already hold an icon: a missing icon must fail here.
test("every button without text has a name and one icon", async ({ page }) => {
  await openShell(page);
  const buttons = await page.locator(".rookieui-shell button").evaluateAll((nodes) =>
    nodes
      .filter((node) => !node.textContent.trim())
      .map((node) => ({
        id: node.id || node.className,
        name: (node.getAttribute("aria-label") || node.getAttribute("title") || "").trim(),
        icons: node.querySelectorAll("[data-icon]").length,
      })),
  );
  // Without a floor the check would also pass on a shell that rendered no such button.
  expect(buttons.length).toBeGreaterThan(20);
  expect(buttons.filter((button) => !button.name || button.icons !== 1)).toEqual([]);
});

// Sizes as the boards draw them: 18px in the 44px tiles, 16px in keys, 14px in the small toolbars.
test("icons take the size of their place", async ({ page }) => {
  await openShell(page);
  const width = (selector) => page.locator(`${selector} [data-icon]`).first();
  await expect(width("#rookieui-txt2img-open-queue-icon")).toHaveCSS("width", "18px");
  await expect(width("#rookieui-txt2img-apply-action-target")).toHaveCSS("width", "16px");
  await expect(width("#rookieui-seed-random")).toHaveCSS("width", "16px");
  await page.locator("#rookieui-tab-img2img").click();
  await expect(width("#rookieui-img2img-source-upload")).toHaveCSS("width", "14px");
});

test("the Workbench toggle keeps the sliders icon, open or closed", async ({ page }) => {
  await openShell(page);
  const toggle = page.locator("#rookieui-txt2img-workbench-toggle");
  const icon = toggle.locator("[data-icon]");

  await expect(icon).toHaveAttribute("data-icon", "controls");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(icon).toHaveAttribute("data-icon", "controls");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(icon).toHaveAttribute("data-icon", "controls");
  await expect(icon).toHaveCount(1);
});

// The two text keys the boards draw with an icon: after the words on the link, before them on Apply Mask.
test("two text keys carry a drawn icon beside their words", async ({ page }) => {
  await openShell(page);
  const link = page.locator("#rookieui-view-github");
  await expect(link).toHaveText("View on GitHub");
  expect(await link.evaluate((node) => node.lastChild.getAttribute?.("data-icon"))).toBe("external");

  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  const apply = page.getByRole("button", { name: "Apply mask to request payload" });
  await expect(apply).toHaveText("Apply Mask");
  expect(await apply.evaluate((node) => node.firstChild.getAttribute?.("data-icon"))).toBe("check");
});
