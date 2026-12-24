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

test("sends MiniMax H3-Image without the hidden values another model left behind", async ({ page }) => {
  await open(page);
  await page.locator("#rookieui-preset").selectOption("sdxl");
  await page.locator("#rookieui-negative-prompt").fill("synthetic negative");

  await page.locator("#rookieui-preset").selectOption("krea2_turbo");
  await page.locator("#rookieui-txt2img-workspace-tab-lora").click();
  await page.locator("#rookieui-template-lora-enabled").check();
  await page.locator("#rookieui-template-lora-trigger-word").fill("synthetic trigger");
  await page.locator("#rookieui-txt2img-workspace-tab-generation").click();
  await page.locator("#rookieui-prompt-enhancement-enabled").check();
  await page.locator("#rookieui-preset").selectOption("flux2_dev");
  await page.locator("#rookieui-flux-guidance").fill("3.5");

  await page.locator("#rookieui-preset").selectOption("minimax_h3_image");
  await expect(page.locator("#rookieui-negative-prompt")).toBeHidden();
  expect(await generate(page)).toMatchObject({
    profile: "minimax_h3_image",
    width: 2048,
    height: 2048,
    steps: 6,
    cfg_scale: 1,
    shift: null,
    flux_guidance: null,
    edit_megapixels: null,
    dtype_profile: "automatic",
    prompt_enhancement_enabled: false,
    lora_name: "",
    template_lora_name: "",
    template_lora_enabled: false,
    template_lora_trigger_word: "",
    negative_prompt: "",
    batch_size: 1,
    hires_enabled: false,
  });

  await page.locator("#rookieui-preset").selectOption("sdxl");
  await expect(page.locator("#rookieui-negative-prompt")).toHaveValue("synthetic negative");
});

test("sends a LoRA chosen in the Lora tab to MiniMax H3-Image, which refuses it by name", async ({ page }) => {
  await open(page);
  await page.locator("#rookieui-txt2img-workspace-tab-lora").click();
  await page.locator("#rookieui-txt2img-lora-item-select").selectOption("detail_tweaker.safetensors");
  await page.locator("#rookieui-txt2img-lora-item-apply").click();
  await page.locator("#rookieui-preset").selectOption("minimax_h3_image");

  // The control is visible and enabled, so its value goes out: a silent drop would give a picture without the LoRA.
  expect((await generate(page)).lora_name).toBe("detail_tweaker.safetensors");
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

test("gives the size controls the limits of the chosen model", async ({ page }) => {
  await page.goto("test-harness.html?roomySizes=1");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await page.locator("#rookieui-preset").selectOption("sdxl");
  await expect(page.locator("#rookieui-width-slider")).toHaveAttribute("max", "4096");
  await expect(page.locator("#rookieui-width")).toHaveAttribute("step", "32");
  await page.locator("#rookieui-width").fill("2720");
  await expect(page.locator("#rookieui-width-slider")).toHaveValue("2720");
  expect((await generate(page)).width).toBe(2720);

  await page.locator("#rookieui-preset").selectOption("sd15");
  await expect(page.locator("#rookieui-width-slider")).toHaveAttribute("max", "2048");
  await expect(page.locator("#rookieui-width")).toHaveValue("512");
});

test("keeps a model's own size step, before and after MOSS", async ({ page }) => {
  await open(page);
  const inputs = ["width", "width-slider", "height", "height-slider"].map((id) => page.locator(`#rookieui-${id}`));

  await page.locator("#rookieui-preset").selectOption("minimax_h3_image");
  for (const input of inputs) {
    await expect(input).toHaveAttribute("step", "32");
    await expect(input).toHaveAttribute("max", "6272");
  }
  await page.locator("#rookieui-preset").selectOption("moss_image_base");
  await expect(inputs[0]).toHaveAttribute("step", "16");
  await page.locator("#rookieui-preset").selectOption("sdxl");
  for (const input of inputs) await expect(input).toHaveAttribute("step", "8");
});

// A page that was not open when the values arrived puts its saved state back when it opens.
async function expectFittedSize(page, prefix) {
  await expect(page.locator(`#rookieui-${prefix}width`)).toHaveValue("2048");
  await expect(page.locator(`#rookieui-${prefix}height`)).toHaveValue("1152");
  await expect(page.locator(`#rookieui-${prefix}width-slider`)).toHaveValue("2048");
  await expect(page.locator(`#rookieui-${prefix}height-slider`)).toHaveValue("1152");
}

test("keeps a fitted size when Txt2Img is opened after a PNG Info restore", async ({ page }) => {
  await page.goto("test-harness.html?importSize=4096x2304");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await page.locator("#rookieui-tab-pnginfo").click();
  await page.setInputFiles("#rookieui-pnginfo-image-file", {
    name: "pnginfo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator("#rookieui-pnginfo-status")).toContainText("Ready to apply txt2img fields");
  await page.locator("#rookieui-pnginfo-apply-txt2img").click();
  await expect(page.locator("#rookieui-pnginfo-status")).toContainText("Applied txt2img fields");
  await page.locator("#rookieui-tab-txt2img").click();

  await expectFittedSize(page, "");
});

test("keeps a fitted size when Img2Img opens with a picture sent to it", async ({ page }) => {
  await page.goto("test-harness.html?importSize=4096x2304");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await generate(page);
  await page.locator("#rookieui-txt2img-action-target").selectOption("img2img");
  await page.locator("#rookieui-txt2img-apply-action-target").click();
  await expect(page.locator("#rookieui-pane-img2img")).toBeVisible();

  await expectFittedSize(page, "img2img-");
  await expect(page.locator("#rookieui-img2img-status")).toContainText("Size set to 2048 x 1152");
});
