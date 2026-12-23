// An ADetailer unit's own model is listed from the folder the page's model names.
const { test, expect } = require("@playwright/test");

test.setTimeout(60000);

const SAME = "Use same checkpoint";
const CHECKPOINT = "realvisxl.safetensors";
const ids = (surface) => ({
  section: `#rookieui-${surface}-adetailer-section`,
  enabled: `#rookieui-${surface}-adetailer-enabled`,
  own: `#rookieui-${surface}-adetailer-use-checkpoint-0`,
  model: `#rookieui-${surface}-adetailer-checkpoint-name-0`,
});

async function open(page, surface, preset) {
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await page.locator(`#rookieui-tab-${surface}`).click();
  await page.locator(preset).selectOption("sdxl");
  await page.locator(ids(surface).section).evaluate((section) => {
    section.open = true;
    section.querySelectorAll("details").forEach((node) => {
      node.open = true;
    });
  });
  await page.locator(ids(surface).enabled).check();
  await page.locator(ids(surface).own).check();
}

const offered = (page, selector) => page.locator(selector).evaluate(
  (select) => Array.from(select.options).filter((option) => !option.disabled).map((option) => option.value),
);

test("offers each model the folder it loads from and brings the chosen name back", async ({ page }) => {
  const { own, model } = ids("txt2img");
  await open(page, "txt2img", "#rookieui-preset");
  await page.locator(model).selectOption(CHECKPOINT);

  await page.locator("#rookieui-preset").selectOption("z_image_turbo");
  await expect(page.locator(own)).toBeChecked();
  await expect(page.locator(own)).toBeEnabled();
  await expect(page.locator(model)).toHaveValue(SAME);
  const diffusion = await offered(page, model);
  expect(diffusion).not.toContain(CHECKPOINT);
  expect(diffusion.length).toBeGreaterThan(1);
  await page.locator(model).selectOption(diffusion[1]);

  await page.locator("#rookieui-preset").selectOption("anima");
  await expect(page.locator(own)).not.toBeChecked();
  await expect(page.locator(own)).toBeDisabled();
  await page.locator("#rookieui-prompt").fill("synthetic words");
  await page.locator("#rookieui-txt2img-submit").click();
  await expect.poll(() => page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.length)).toBe(1);
  const sent = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img[0].adetailer);
  expect(sent.units.filter((unit) => unit.use_checkpoint)).toEqual([]);

  await page.locator("#rookieui-preset").selectOption("sdxl");
  await expect(page.locator(own)).toBeChecked();
  await expect(page.locator(model)).toHaveValue(CHECKPOINT);
  expect(await offered(page, model)).not.toContain(diffusion[1]);

  await page.locator("#rookieui-preset").selectOption("z_image_turbo");
  await expect(page.locator(model)).toHaveValue(diffusion[1]);
});

test("leaves a unit's checkpoint as it was in Img2Img with an SD model", async ({ page }) => {
  const { own, model } = ids("img2img");
  await open(page, "img2img", "#rookieui-img2img-preset");
  await expect(page.locator(own)).toBeEnabled();
  await page.locator(model).selectOption(CHECKPOINT);
  await expect(page.locator(model)).toHaveValue(CHECKPOINT);
});
