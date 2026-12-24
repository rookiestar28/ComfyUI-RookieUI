const { test, expect } = require("@playwright/test");

test.setTimeout(60000);

async function open(page) {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
}

async function generate(page) {
  const count = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.length);
  await page.locator("#rookieui-prompt").fill("synthetic words");
  await page.locator("#rookieui-txt2img-submit").click();
  await expect.poll(() => page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.length)).toBe(count + 1);
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123");
  return page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
}

test("sends the Template LoRA switch, strength and trigger word as they are set", async ({ page }) => {
  await open(page);
  await page.locator("#rookieui-preset").selectOption("krea2_turbo");

  expect((await generate(page)).template_lora_enabled).toBe(false);

  await page.locator("#rookieui-txt2img-workspace-tab-lora").click();
  await page.locator("#rookieui-template-lora-enabled").check();
  await page.locator("#rookieui-template-lora-strength").fill("0.6");
  await page.locator("#rookieui-template-lora-trigger-word").fill("synthetic trigger");
  expect(await generate(page)).toMatchObject({
    template_lora_enabled: true,
    template_lora_strength: 0.6,
    template_lora_trigger_word: "synthetic trigger",
  });
});

test("sends the chosen Ideogram mode", async ({ page }) => {
  await open(page);
  await page.locator("#rookieui-preset").selectOption("ideogram4");
  await page.locator("#rookieui-ideogram-mode").selectOption("turbo");

  expect((await generate(page)).ideogram_mode).toBe("turbo");
});

test("sends the edit megapixels of an Img2Img image-edit model", async ({ page }) => {
  await open(page);
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-preset").selectOption("qwen_image_edit");
  await page.locator("#rookieui-img2img-edit-megapixels").fill("2.25");
  await page.locator("#rookieui-image-asset").fill("public-test-source.png");
  await page.locator("#rookieui-img2img-form").evaluate((form) => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  await expect.poll(() => page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img.length)).toBe(1);
  expect(await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img[0].edit_megapixels)).toBe(2.25);
});

test("does not send a hidden Negative Prompt or Schedule Type from Img2Img, and keeps the text", async ({ page }) => {
  await open(page);
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-preset").selectOption("sd15");
  await page.locator("#rookieui-img2img-negative-prompt").fill("synthetic negative");
  await page.locator("#rookieui-img2img-preset").selectOption("flux2_image_edit");
  await expect(page.locator("#rookieui-img2img-negative-prompt")).toBeHidden();
  await page.locator("#rookieui-image-asset").fill("public-test-source.png");
  await page.locator("#rookieui-img2img-form").evaluate((form) => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  await expect.poll(() => page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img.length)).toBe(1);
  const request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img[0]);
  expect(request.negative_prompt).toBe("");
  expect(request.scheduler_name).toBe("");

  await page.locator("#rookieui-img2img-preset").selectOption("sd15");
  await expect(page.locator("#rookieui-img2img-negative-prompt")).toHaveValue("synthetic negative");
});
