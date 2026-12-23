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

const WB = "#rookieui-txt2img-workbench";

async function openWorkbenchRows(page) {
  await openShell(page);
  await page.locator("#rookieui-prompt").fill("red mug, white table");
  await page.locator(`${WB}-toggle`).click();
  await page.locator(`${WB}-capture`).click();
  await expect(page.locator(`${WB}-token-delete-1`)).toBeVisible();
}

test("every key without words shows its name on hover", async ({ page }) => {
  await openWorkbenchRows(page);
  const keys = await page.locator(".rookieui-shell :is(button, label)").evaluateAll((nodes) =>
    nodes
      .filter((node) => !node.textContent.trim() && node.querySelector("[data-icon]"))
      .map((node) => ({ id: node.id, ui: node.dataset.pwUi ?? "", title: node.title.trim() })),
  );
  expect(keys.some(({ id }) => id.endsWith("-token-delete-1"))).toBe(true);
  expect(keys.some(({ ui }) => ui === "inline-settings-api")).toBe(true);
  const unnamed = keys.filter(({ title }) => !title);
  // The gear alone has no tooltip: it would cover the box that opens under the key. The box shows the name instead.
  expect(unnamed.length).toBeGreaterThan(0);
  expect(unnamed.filter(({ ui }) => ui !== "inline-settings-anchor")).toEqual([]);

  const box = page.locator(`${WB}-inline-settings-hoverbox`);
  await expect(box).toBeHidden();
  await page.locator(`${WB}-inline-settings`).hover();
  const caption = box.getByText("Preferences", { exact: true });
  await expect(caption).toBeVisible();
  const [captionBox, firstKey] = [await caption.boundingBox(), await page.locator(`${WB}-inline-settings-api`).boundingBox()];
  expect(captionBox.y + captionBox.height).toBeLessThanOrEqual(firstKey.y);
});

for (const theme of ["dark", "light"]) {
  test(`every icon on a Workbench key has a hue, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openWorkbenchRows(page);
    await page.locator(`${WB}-inline-settings`).hover();
    const icons = await page.locator(`${WB}-section`).evaluate((section) => {
      const ink = getComputedStyle(section.closest(".rookieui-shell")).color;
      return Array.from(section.querySelectorAll("button > svg[data-icon], label svg[data-icon]"), (icon) => ({
        name: icon.dataset.icon,
        disabled: Boolean(icon.closest("button")?.disabled),
        open: icon.parentElement.dataset.active === "true",
        plain: getComputedStyle(icon).color === ink,
        asKey: getComputedStyle(icon).color === getComputedStyle(icon.parentElement).color,
      }));
    });
    // The chevron belongs to the words of the language key.
    const keys = icons.filter(({ name }) => name !== "chevron-down");
    expect(new Set(keys.map(({ name }) => name)).size).toBeGreaterThanOrEqual(20);
    const ready = keys.filter(({ disabled, open }) => !disabled && !open);
    expect(ready.filter(({ plain }) => plain)).toEqual([]);
    // Upsample is off without its host node: grey like every disabled key.
    const off = keys.filter(({ disabled }) => disabled);
    expect(off.map(({ name }) => name)).toContain("bolt");
    expect(off.filter(({ asKey }) => !asKey)).toEqual([]);
  });
}

test("a Workbench key whose panel is open keeps the ink of the key", async ({ page }) => {
  await openShell(page);
  const history = page.locator(`${WB}-inline-history`);
  const same = () =>
    history.evaluate((key) => getComputedStyle(key).color === getComputedStyle(key.querySelector("svg")).color);
  expect(await same()).toBe(false);
  await history.click();
  await expect(history).toHaveAttribute("data-active", "true");
  await expect.poll(same).toBe(true);
});

test("forced colours leave the Workbench icons to the system", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openShell(page);
  const copy = page.locator(`${WB}-inline-copy`);
  expect(
    await copy.evaluate((key) => getComputedStyle(key).color === getComputedStyle(key.querySelector("svg")).color),
  ).toBe(true);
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
