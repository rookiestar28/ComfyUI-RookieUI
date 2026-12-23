// Looks that only a browser can show: plate heights, select faces, the ink on the mask well and slider fills.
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

  // The Workbench draws itself again just after it opens, so what is read is read anew on every try.
  await expect(async () => {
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
  }).toPass();

  const expected = await page.locator("#rookieui-sampler").evaluate((node) => getComputedStyle(node).backgroundImage);
  // The select face is a gradient under the chevron; a select dressed as an input has the chevron alone.
  expect(expected).toContain("gradient");
  const provider = page.locator("select.rookieui-shell__prompt-workbench-provider-select").first();
  await expect(provider).toHaveCSS("background-image", expected);
});

test("the placeholder on the mask canvas reads on the field well in both themes", async ({ page }) => {
  const grounds = [];
  for (const theme of ["light", "dark"]) {
    await openShell(page, theme);
    await page.locator("#rookieui-tab-img2img").click();
    await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
    const placeholder = page.locator("#rookieui-img2img-mask-editor .rookieui-shell__mask-editor-placeholder");
    await placeholder.scrollIntoViewIfNeeded();
    await expect(placeholder).toBeVisible();
    const ink = await placeholder.evaluate((node) => getComputedStyle(node).color);
    // The placeholder fills the well and its words stand in the middle, so this pixel is beside them.
    const shot = (await placeholder.screenshot()).toString("base64");
    const ground = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const copy = document.createElement("canvas");
      copy.width = image.width;
      copy.height = image.height;
      const context = copy.getContext("2d");
      context.drawImage(image, 0, 0);
      return Array.from(context.getImageData(Math.floor(image.width * 0.15), Math.floor(image.height / 2), 1, 1).data.slice(0, 3));
    }, shot);
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((value) => {
        const part = value / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [low, high] = [luminance(ink.match(/\d+/g).slice(0, 3).map(Number)), luminance(ground)].sort((a, b) => a - b);
    expect((high + 0.05) / (low + 0.05), `${theme}: ${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    // The field, not the black of an unpainted mask.
    expect(Math.min(...ground), `${theme}: ${ground}`).toBeGreaterThan(15);
    grounds.push(ground);
  }
  // Without this, a theme that did not switch would pass.
  expect(grounds[0]).not.toEqual(grounds[1]);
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
