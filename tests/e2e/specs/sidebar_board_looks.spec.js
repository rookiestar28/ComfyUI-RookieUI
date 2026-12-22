// Looks that only a browser can show: plate heights, select faces, the ink on the mask canvas and slider fills.
import { expect, test } from "@playwright/test";

async function openShell(page, theme = "light") {
  await page.emulateMedia({ colorScheme: theme });
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
}

test("workbench: a summary plate is 48px with one line, and its selects wear the select face", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-txt2img-workbench-toggle").click();
  const body = page.locator("#rookieui-txt2img-workbench-body");
  await expect(body).toBeVisible();

  const plates = await body.locator(".rookieui-shell__prompt-workbench-card").evaluateAll((nodes) => nodes.map((node) => {
    const value = node.querySelector(".rookieui-shell__prompt-workbench-card-value");
    const box = node.getBoundingClientRect();
    return { top: Math.round(box.top), height: Math.round(box.height), lines: Math.round(value.getBoundingClientRect().height / 16) };
  }));
  // A row of the grid is as tall as its tallest plate.
  const rows = new Map();
  for (const plate of plates) rows.set(plate.top, Math.max(rows.get(plate.top) ?? 1, plate.lines));
  expect(plates.map((plate) => plate.height)).toEqual(plates.map((plate) => 32 + 16 * rows.get(plate.top)));
  expect(plates.map((plate) => plate.height)).toContain(48);

  const face = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundImage);
  const provider = page.locator("select.rookieui-shell__prompt-workbench-provider-select").first();
  expect(await face(provider)).toBe(await face(page.locator("#rookieui-sampler")));
});

test("the placeholder on the black mask canvas has the same ink in both themes", async ({ page }) => {
  const seen = [];
  for (const theme of ["light", "dark"]) {
    await openShell(page, theme);
    const themed = await page
      .locator(".rookieui-shell")
      .first()
      .evaluate((node) => getComputedStyle(node).getPropertyValue("--rookieui-text-muted").trim());
    const ink = await page
      .locator(".rookieui-shell__mask-editor-placeholder")
      .first()
      .evaluate((node) => getComputedStyle(node).color);
    seen.push({ themed, ink });
  }
  // Without this, a theme that did not switch would pass.
  expect(seen[0].themed).not.toBe(seen[1].themed);
  expect(seen[0].ink).toBe(seen[1].ink);
});

test("a brush slider's fill follows its value, also a value set by code", async ({ page }) => {
  await openShell(page);
  const fills = await page
    .locator(".rookieui-shell__canvas-brush-control input[type=range]")
    .first()
    .evaluate((slider) => {
      const read = () => slider.style.getPropertyValue("--rookieui-slider-progress");
      slider.value = slider.max;
      const full = read();
      slider.value = slider.min;
      return [full, read()];
    });
  expect(fills).toEqual(["100%", "0%"]);
});
