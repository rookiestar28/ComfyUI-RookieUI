const { test, expect } = require("@playwright/test");

const E2E_DTYPE_PROFILE_IDS = [
  "automatic",
  "automatic_fp16_lora",
  "nf4",
  "fp4",
  "float8_e4m3fn",
  "float8_e5m2",
];
const E2E_VAE_OPTIONS = [
  "Automatic",
  "ae.safetensors",
  "flux2-vae.safetensors",
  "full_encoder_small_decoder.safetensors",
  "qwen_image_vae.safetensors",
  "qwen_image_2.1_vae_bf16.safetensors",
];
const E2E_PREVIEW_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=";
const E2E_FINAL_OUTPUT_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNkZGJmYGZmbgAAANUAkaVBWMMAAAAASUVORK5CYII=";

async function setTxt2ImgPreviewImage(page, src = E2E_PREVIEW_DATA_URL) {
  await page.evaluate((imageSrc) => {
    const previewBox = document.getElementById("rookieui-txt2img-preview");
    previewBox.innerHTML = "";
    const image = document.createElement("img");
    image.className = "rookieui-shell__preview-image";
    image.src = imageSrc;
    previewBox.appendChild(image);
    previewBox.__previewFullscreenController?.syncImage?.();
  }, src);
}

async function expectImg2ImgPreviewImportFields(page, { mode = "img2img" } = {}) {
  // IMPORTANT: Issue 3 regressions passed when tests checked only pane/image state; keep exact field assertions here.
  await expect(page.locator("#rookieui-pane-img2img")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-preview img")).toHaveAttribute("src", E2E_FINAL_OUTPUT_DATA_URL);
  await expect(page.locator("#rookieui-img2img-mode")).toHaveValue(mode);
  await expect(page.locator("#rookieui-img2img-prompt")).toHaveValue("e2e imported prompt");
  await expect(page.locator("#rookieui-img2img-negative-prompt")).toHaveValue("e2e imported negative");
  await expect(page.locator("#rookieui-img2img-steps")).toHaveValue("31");
  await expect(page.locator("#rookieui-img2img-sampler")).toHaveValue("euler_ancestral");
  await expect(page.locator("#rookieui-img2img-scheduler")).toHaveValue("normal");
  await expect(page.locator("#rookieui-img2img-cfg-scale")).toHaveValue("6.5");
  await expect(page.locator("#rookieui-img2img-seed")).toHaveValue("987654");
  await expect(page.locator("#rookieui-img2img-width")).toHaveValue("768");
  await expect(page.locator("#rookieui-img2img-height")).toHaveValue("768");
  await expect(page.locator("#rookieui-img2img-checkpoint")).toHaveValue("realvisxl.safetensors");
  await expect(page.locator("#rookieui-img2img-vae")).toHaveValue("Automatic");
  await expect(page.locator("#rookieui-img2img-clip-skip")).toHaveValue("2");
}

test("loads the RookieUI bootstrap harness", async ({ page }) => {
  await page.goto("test-harness.html");
  await page.evaluate(() => {
    let fullscreenElement = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get() {
        return fullscreenElement;
      },
    });
    HTMLElement.prototype.requestFullscreen = async function requestFullscreenShim() {
      fullscreenElement = this;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    document.exitFullscreen = async function exitFullscreenShim() {
      fullscreenElement = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
  });
  await expect(page.locator("#rookieui-title")).toHaveText("RookieUI Bootstrap Harness");
  await expect(page.locator("#rookieui-root")).toContainText('"hostSurface":"standalone-web"', { timeout: 15000 });
  await expect(page.locator("#rookieui-root")).toContainText('"hostSurfaceSupported":true');
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await expect(page.locator("#rookieui-header-version")).toHaveText("v0.1.0");
  await expect(page.locator("#rookieui-view-github")).toHaveText("View on GitHub");
  await expect(page.locator("#mock-sidebar-tabs")).toHaveCSS("min-width", "980px");
  await expect(page.locator(".side-bar-panel")).toHaveCSS("min-width", "980px");
  await expect(page.locator(".sidebar-content-container")).toHaveCSS("min-width", "980px");
  await expect(page.locator("#mock-sidebar-tabs")).toHaveAttribute("data-theme", "normal");
  await expect(page.locator("#mock-sidebar-tabs")).not.toContainText("Rookie Mode");
  await expect(page.locator("#mock-sidebar-tabs")).not.toContainText("Server capabilities");
  await expect(page.locator("#rookieui-txt2img-quicksettings")).toBeVisible();
  await expect(page.locator("#rookieui-low-bits-quicksetting")).toBeVisible();
  const txt2imgLowBitsOptions = await page.locator("#rookieui-low-bits option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(txt2imgLowBitsOptions).toEqual(E2E_DTYPE_PROFILE_IDS);
  const txt2imgCheckpointOptions = await page.locator("#rookieui-checkpoint option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(txt2imgCheckpointOptions).toContain("realvisxl.safetensors");
  expect(txt2imgCheckpointOptions).not.toContain("__host_default__");
  const txt2imgVaeOptions = await page.locator("#rookieui-vae option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(txt2imgVaeOptions).toEqual(E2E_VAE_OPTIONS);
  await expect(page.locator("#rookieui-preset")).toHaveCSS("min-height", "32px");
  await expect(page.locator("#rookieui-checkpoint")).toHaveCSS("min-height", "32px");
  await expect(page.locator("#rookieui-preset-quicksetting .rookieui-shell__quicksetting-label")).toHaveCSS(
    "font-size",
    "12px",
  );
  await expect(page.locator("#rookieui-preset-quicksetting .rookieui-shell__quicksetting-label")).toHaveCSS(
    "font-weight",
    "500",
  );
  await expect(page.locator("#rookieui-prompt")).toHaveCSS("min-height", "160px");
  await expect(page.locator("#rookieui-pane-txt2img .rookieui-shell__prompt-field .rookieui-shell__field-label")).toHaveCount(0);
  await expect(page.locator("#rookieui-txt2img-submit")).toHaveCSS("font-size", "14px");
  await expect(page.locator("#rookieui-txt2img-submit")).toHaveCSS("font-weight", "400");
  const promptPlaceholderStyles = await page.locator("#rookieui-prompt").evaluate((node) => {
    const styles = getComputedStyle(node, "::placeholder");
    return {
      fontSize: styles.fontSize,
      fontWeight: styles.fontWeight,
    };
  });
  expect(promptPlaceholderStyles).toEqual({ fontSize: "13px", fontWeight: "400" });
  const sizeFieldLabel = page.locator("#rookieui-steps-field .rookieui-shell__field-label");
  await expect(sizeFieldLabel).toHaveCSS("font-size", "12px");
  await expect(sizeFieldLabel).toHaveCSS("font-weight", "500");
  const alignment = await page.evaluate(() => {
    const pane = document.querySelector("#rookieui-pane-txt2img");
    const rect = (selector) => pane.querySelector(selector).getBoundingClientRect();
    const rail = rect(".rookieui-shell__prompt-band > .rookieui-shell__action-rail");
    return {
      topDelta: Math.abs(rect(".rookieui-shell__card").top - rail.top),
      tileGap: rect(".rookieui-shell__mini-actions").top - rect("#rookieui-txt2img-submit").bottom,
    };
  });
  expect(alignment.topDelta).toBeLessThanOrEqual(1);
  expect(Math.abs(alignment.tileGap - 12)).toBeLessThanOrEqual(1);
  const txt2imgHeroHeight = await page.locator("#rookieui-txt2img-submit").evaluate((node) => {
    return Math.round(node.getBoundingClientRect().height);
  });
  expect(txt2imgHeroHeight).toBe(80);
  await expect(page.locator("#rookieui-txt2img-action-target")).toBeVisible();
  await expect(page.locator("#rookieui-txt2img-apply-action-target")).toBeVisible();
  await expect(page.locator("#rookieui-txt2img-open-queue-icon .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "queue");
  await expect(page.locator("#rookieui-txt2img-open-pnginfo .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "info");
  await expect(page.locator("#rookieui-txt2img-apply-action-target .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "send");
  await expect(page.locator("#rookieui-txt2img-preview-pnginfo")).toHaveAttribute("aria-label", "Inspect PNG Info");
  await expect(page.locator("#rookieui-txt2img-preview-inpaint .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "brush");
  await expect(page.locator("#rookieui-txt2img-preview-extras")).toHaveAttribute("aria-label", "Send to Extras");
  await expect(page.locator("#rookieui-txt2img-preview-extras .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "upscale");
  const txt2imgActionTargetLabels = await page.locator("#rookieui-txt2img-action-target option").evaluateAll((options) =>
    options.map((option) => option.textContent),
  );
  expect(txt2imgActionTargetLabels).toEqual([
    "Queue / History",
    "Inspect PNG Info",
    "Send to Img2Img",
    "Send to Inpaint",
    "Send to Extras",
  ]);
  await expect(
    page.locator("#rookieui-pane-txt2img .rookieui-shell__preview-toolbar .rookieui-shell__mini-action--icon"),
  ).toHaveCount(7);
  await expect(
    page.locator("#rookieui-pane-txt2img .rookieui-shell__preview-overlay-toolbar #rookieui-txt2img-preview-fullscreen"),
  ).toBeVisible();
  await page.evaluate(() => {
    const previewBox = document.getElementById("rookieui-txt2img-preview");
    previewBox.innerHTML = "";
    const image = document.createElement("img");
    image.className = "rookieui-shell__preview-image";
    image.src =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=";
    previewBox.appendChild(image);
    previewBox.__previewFullscreenController?.syncImage?.();
  });
  await page.locator("#rookieui-txt2img-preview").click();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        document.fullscreenElement?.classList?.contains("rookieui-shell__preview-surface") ?? false,
      ),
    )
    .toBe(true);
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("entered fullscreen mode");
  await page.locator("#rookieui-txt2img-preview").click();
  await expect
    .poll(async () => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("exited fullscreen mode");
  await page.evaluate(() => {
    const previewBox = document.getElementById("rookieui-txt2img-preview");
    previewBox.innerHTML = "";
    const placeholder = document.createElement("span");
    placeholder.className = "rookieui-shell__preview-placeholder";
    placeholder.textContent = "Generation preview will update while the job is running.";
    previewBox.appendChild(placeholder);
    previewBox.__previewFullscreenController?.syncImage?.();
  });
  await expect(page.locator("#rookieui-steps-slider")).toHaveCSS("accent-color", "rgb(78, 134, 235)");
  const sliderBackground = await page.locator("#rookieui-steps-slider").evaluate((node) => {
    return getComputedStyle(node).backgroundImage;
  });
  expect(sliderBackground).toContain("rgb(78, 134, 235)");
  expect(sliderBackground).toContain("rgb(217, 219, 225)");
  await expect(page.locator("#rookieui-tab-txt2img")).toHaveClass(/is-active/);
  await expect(page.locator("#rookieui-tab-txt2img")).toHaveCSS("font-size", "12px");
  await expect(page.locator("#rookieui-tab-txt2img")).toHaveCSS("font-weight", "600");
  await expect(page.locator("#rookieui-shell-tabs")).toHaveCSS("border-bottom-width", "0px");
  await expect(page.locator("#rookieui-txt2img-workspace-tab-generation")).toHaveCSS("font-size", "13px");
  await expect(page.locator("#rookieui-txt2img-workspace-tab-generation")).toHaveCSS("font-weight", "600");
  await expect(page.locator("#rookieui-txt2img-workspace-tabs")).toHaveCSS("border-bottom-width", "1px");
  await expect(page.locator("#rookieui-profile")).toHaveCount(0);
  await expect(page.locator("#rookieui-img2img-profile")).toHaveCount(0);
  await expect(page.locator("#mock-sidebar-tabs")).not.toContainText("Shared Model Inventory");
  await expect(page.locator("#rookieui-checkpoint-list")).toHaveCount(0);
  await expect(page.locator("#rookieui-vae-list")).toHaveCount(0);
  await expect(page.locator("#rookieui-text-encoder-list")).toHaveCount(0);
  await expect(page.locator("#rookieui-prompt")).toHaveValue("");
  await expect(page.locator("#rookieui-prompt")).toHaveAttribute("placeholder", /Ctrl\+Enter to Generate/);
  await expect(page.locator("#rookieui-negative-prompt")).toHaveAttribute("placeholder", /Ctrl\+Enter to Generate/);
  await page.locator("#rookieui-prompt").fill("   ");
  await expect(page.locator("#rookieui-prompt")).toHaveValue("");
  await expect(page.locator("#rookieui-prompt-counter")).toHaveText("0/75");
  await expect(page.locator("#rookieui-cfg-scale")).toHaveAttribute("step", "0.01");
  await expect(page.locator("#rookieui-hires-scale")).toHaveAttribute("step", "0.01");
  await expect(page.locator("#rookieui-hires-denoise")).toHaveAttribute("step", "0.01");
  await expect(page.locator("#rookieui-hires-denoise")).toHaveAttribute("max", "1");
  await expect(page.locator("#rookieui-img2img-cfg-scale")).toHaveAttribute("step", "0.01");
  await expect(page.locator("#rookieui-denoise-strength")).toHaveAttribute("step", "0.01");
  await expect(page.locator("#rookieui-img2img-hires-denoise")).toHaveAttribute("max", "1");
  await expect(page.locator("#rookieui-sampler")).toHaveJSProperty("tagName", "SELECT");
  await expect(page.locator("#rookieui-scheduler")).toHaveJSProperty("tagName", "SELECT");
  await expect(page.locator("#rookieui-steps-slider")).toBeVisible();
  await expect(page.locator("#rookieui-width-slider")).toBeVisible();
  await expect(page.locator("#rookieui-batch-count")).toHaveValue("1");
  await expect(page.locator("#rookieui-hires-enabled")).toHaveClass(/rookieui-shell__checkbox/);
  await expect(page.locator("#rookieui-pane-txt2img")).toBeVisible();
  await expect(page.locator("#rookieui-pane-img2img")).toBeHidden();
  await expect(page.locator("#rookieui-pane-img2img")).toHaveAttribute("hidden", "");
  await page.locator("#rookieui-txt2img-open-queue-icon").click();
  await expect(page.locator("#rookieui-pane-queue")).toBeVisible();
  await page.locator("#rookieui-tab-txt2img").click();
  const txt2imgHeroWidth = await page.locator("#rookieui-txt2img-submit").evaluate((node) => {
    return Math.round(node.getBoundingClientRect().width);
  });
  const txt2imgRail = await page.locator("#rookieui-pane-txt2img .rookieui-shell__action-rail").evaluate((node) => {
    const style = getComputedStyle(node);
    const width = node.getBoundingClientRect().width;
    const inset = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
      .reduce((sum, name) => sum + parseFloat(style[name]), 0);
    return { width, content: width - inset };
  });
  expect(Math.abs(txt2imgRail.width - 272)).toBeLessThanOrEqual(1);
  expect(Math.abs(txt2imgHeroWidth - txt2imgRail.content)).toBeLessThanOrEqual(1);
  const txt2imgActionRailLayout = await page.evaluate(() => {
    const heroRect = document.querySelector("#rookieui-txt2img-submit")?.getBoundingClientRect();
    const miniActionsRect = document.querySelector("#rookieui-pane-txt2img .rookieui-shell__mini-actions")?.getBoundingClientRect();
    const actionTargetRowRect = document.querySelector("#rookieui-txt2img-action-target")?.closest(".rookieui-shell__action-target-row")?.getBoundingClientRect();
    return {
      miniLeftDelta: Math.abs((miniActionsRect?.left ?? 0) - (heroRect?.left ?? 0)),
      targetLeftDelta: Math.abs((actionTargetRowRect?.left ?? 0) - (heroRect?.left ?? 0)),
      targetWidth: Math.round(actionTargetRowRect?.width ?? 0),
    };
  });
  expect(txt2imgActionRailLayout.miniLeftDelta).toBeLessThanOrEqual(2);
  expect(txt2imgActionRailLayout.targetLeftDelta).toBeLessThanOrEqual(2);
  expect(Math.abs(txt2imgActionRailLayout.targetWidth - txt2imgHeroWidth)).toBeLessThanOrEqual(2);
  await page.locator("#rookieui-txt2img-action-target").selectOption("extras");
  await page.locator("#rookieui-txt2img-apply-action-target").click();
  await expect(page.locator("#rookieui-pane-extras")).toBeVisible();
  await expect(page.locator("#rookieui-extras-generate-open-queue .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "queue");
  await expect(page.locator("#rookieui-extras-generate-open-pnginfo .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "info");
  const extrasHeroWidth = await page.locator("#rookieui-extras-submit").evaluate((node) => {
    return Math.round(node.getBoundingClientRect().width);
  });
  const extrasCard = await page.locator("#rookieui-pane-extras .rookieui-shell__action-rail").evaluate((rail) => {
    const style = getComputedStyle(rail);
    const inside = rail.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return { width: rail.getBoundingClientRect().width, inside };
  });
  expect(Math.abs(extrasCard.width - 420)).toBeLessThanOrEqual(1);
  expect(Math.abs(extrasHeroWidth - extrasCard.inside)).toBeLessThanOrEqual(1);
  const extrasAlignment = await page.evaluate(() => {
    const sourceCard = document.querySelector("#rookieui-extras-source");
    const rail = document.querySelector("#rookieui-pane-extras .rookieui-shell__action-rail");
    const sourceRect = sourceCard?.getBoundingClientRect();
    const railRect = rail?.getBoundingClientRect();
    return {
      topDelta: Math.abs((sourceRect?.top ?? 0) - (railRect?.top ?? 0)),
    };
  });
  expect(extrasAlignment.topDelta).toBeLessThanOrEqual(2);
  await page.locator("#rookieui-tab-txt2img").click();

  // CRITICAL: this preset matrix pins the clip-skip regression seam; profile switches must never hard-disable input/slider.
  const diffusionModelOptions = [
    "moss_image_base_int8_convrot.safetensors",
    "moss_image_sft_int8_convrot.safetensors",
    "flux1-dev.safetensors",
    "flux1-dev-kontext_fp8_scaled.safetensors",
    "flux2_dev_fp8mixed.safetensors",
    "qwen_image_2512_fp8_e4m3fn.safetensors",
    "qwen_image_2.1_int8_convrot.safetensors",
    "qwen_image_edit_fp8_e4m3fn.safetensors",
    "FireRed-Image-Edit-1.1-transformer.safetensors",
    "flux-2-klein-base-4b.safetensors",
    "flux-2-klein-base-9b-fp8.safetensors",
    "flux-2-klein-9b-kv-fp8.safetensors",
    "anima-preview3-base.safetensors",
    "Chroma1-HD-fp8mixed.safetensors",
    "ernie-image.safetensors",
    "ernie-image-turbo.safetensors",
    "hidream_i1_dev_fp8.safetensors",
    "hidream_i1_fast_fp8.safetensors",
    "hidream_i1_full_fp8.safetensors",
    "krea2_turbo.safetensors",
    "longcat_image_bf16.safetensors",
    "longcat_image_edit_bf16.safetensors",
    "z_image_bf16.safetensors",
    "z_image_turbo_bf16.safetensors",
  ];
  const diffusionProfileDefaults = {
    flux: "flux1-dev.safetensors",
    qwen_image: "qwen_image_2512_fp8_e4m3fn.safetensors",
    qwen_image_21: "qwen_image_2.1_int8_convrot.safetensors",
    klein_4b: "flux-2-klein-base-4b.safetensors",
    klein_9b: "flux-2-klein-base-9b-fp8.safetensors",
    anima: "anima-preview3-base.safetensors",
    chroma: "Chroma1-HD-fp8mixed.safetensors",
    ernie_image: "ernie-image.safetensors",
    ernie_image_turbo: "ernie-image-turbo.safetensors",
    hidream_i1_dev_fp8: "hidream_i1_dev_fp8.safetensors",
    hidream_i1_fast: "hidream_i1_fast_fp8.safetensors",
    hidream_i1_full: "hidream_i1_full_fp8.safetensors",
    longcat_image: "longcat_image_bf16.safetensors",
    z_image: "z_image_bf16.safetensors",
    z_image_turbo: "z_image_turbo_bf16.safetensors",
  };
  const clipSkipPresetMatrix = [
    { id: "sd15", textEncoderVisible: false, ignoredHint: false },
    { id: "sdxl", textEncoderVisible: false, ignoredHint: true },
    { id: "pony", textEncoderVisible: false, ignoredHint: true },
    { id: "illustrious", textEncoderVisible: false, ignoredHint: true },
    { id: "noob", textEncoderVisible: false, ignoredHint: true },
    { id: "anima", textEncoderVisible: false, ignoredHint: true },
    { id: "chroma", textEncoderVisible: false, ignoredHint: true },
    { id: "ernie_image", textEncoderVisible: false, ignoredHint: true },
    { id: "ernie_image_turbo", textEncoderVisible: false, ignoredHint: true },
    { id: "flux", textEncoderVisible: false, ignoredHint: true },
    { id: "klein_4b", textEncoderVisible: false, ignoredHint: true },
    { id: "klein_9b", textEncoderVisible: false, ignoredHint: true },
    { id: "hidream_i1_dev_fp8", textEncoderVisible: false, ignoredHint: true },
    { id: "hidream_i1_fast", textEncoderVisible: false, ignoredHint: true },
    { id: "hidream_i1_full", textEncoderVisible: false, ignoredHint: true },
    { id: "longcat_image", textEncoderVisible: false, ignoredHint: true },
    { id: "qwen_image", textEncoderVisible: false, ignoredHint: true },
    { id: "qwen_image_21", textEncoderVisible: false, ignoredHint: true },
    { id: "z_image", textEncoderVisible: false, ignoredHint: true },
    { id: "z_image_turbo", textEncoderVisible: false, ignoredHint: true },
  ];

  for (const row of clipSkipPresetMatrix) {
    await page.locator("#rookieui-preset").selectOption(row.id);
    await expect(page.locator("#rookieui-clip-skip")).toBeEnabled();
    await expect(page.locator("#rookieui-clip-skip-slider")).toBeEnabled();
    if (row.textEncoderVisible) {
      await expect(page.locator("#rookieui-text-encoder")).toBeVisible();
    } else {
      await expect(page.locator("#rookieui-text-encoder")).toBeHidden();
    }
    if (row.ignoredHint) {
      await expect(page.locator("#rookieui-clip-skip")).toHaveAttribute("data-execution-hint", "ignored");
    } else {
      await expect(page.locator("#rookieui-clip-skip")).not.toHaveAttribute("data-execution-hint", "ignored");
    }
    if (row.id in diffusionProfileDefaults) {
      await expect(page.locator("#rookieui-checkpoint")).toHaveAttribute("data-model-category", "diffusion_models");
      const checkpointOptions = await page.locator("#rookieui-checkpoint option").evaluateAll((options) =>
        options.map((option) => option.value),
      );
      expect(checkpointOptions).toEqual(diffusionModelOptions);
      await expect(page.locator("#rookieui-checkpoint")).toHaveValue(diffusionProfileDefaults[row.id]);
    } else {
      await expect(page.locator("#rookieui-checkpoint")).toHaveAttribute("data-model-category", "checkpoints");
    }
  }
  await page.locator("#rookieui-tab-queue").click();
  await page.locator("#rookieui-tab-txt2img").click();
  await expect(page.locator("#rookieui-clip-skip")).toBeEnabled();
  await expect(page.locator("#rookieui-clip-skip-slider")).toBeEnabled();

  await page.locator("#rookieui-txt2img-preview-img2img").click();
  await expect(page.locator("#rookieui-pane-img2img")).toBeVisible();
  const img2imgLowBitsOptions = await page.locator("#rookieui-img2img-low-bits option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(img2imgLowBitsOptions).toEqual(E2E_DTYPE_PROFILE_IDS);
  const img2imgVaeOptions = await page.locator("#rookieui-img2img-vae option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(img2imgVaeOptions).toEqual(E2E_VAE_OPTIONS);
  const img2imgPresetValues = await page.locator("#rookieui-img2img-preset option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(img2imgPresetValues).toEqual([
    "sd15",
    "sdxl",
    "pony",
    "illustrious",
    "noob",
    "qwen_image_21_edit",
    "qwen_image_edit",
    "qwen_image_edit_2511",
    "firered_image_edit",
    "firered_image_edit_lightning",
    "flux_kontext_dev_edit",
    "flux2_image_edit",
    "klein_9b_kv_image_edit",
    "longcat_image_edit",
  ]);
  for (const row of clipSkipPresetMatrix.filter((entry) =>
    ["sd15", "sdxl", "pony", "illustrious", "noob"].includes(entry.id),
  )) {
    await page.locator("#rookieui-img2img-preset").selectOption(row.id);
    await expect(page.locator("#rookieui-img2img-clip-skip")).toBeEnabled();
    await expect(page.locator("#rookieui-img2img-clip-skip-slider")).toBeEnabled();
    if (row.textEncoderVisible) {
      await expect(page.locator("#rookieui-img2img-text-encoder")).toBeVisible();
    } else {
      await expect(page.locator("#rookieui-img2img-text-encoder")).toBeHidden();
    }
    if (row.ignoredHint) {
      await expect(page.locator("#rookieui-img2img-clip-skip")).toHaveAttribute("data-execution-hint", "ignored");
    } else {
      await expect(page.locator("#rookieui-img2img-clip-skip")).not.toHaveAttribute("data-execution-hint", "ignored");
    }
    if (row.id in diffusionProfileDefaults) {
      await expect(page.locator("#rookieui-img2img-checkpoint")).toHaveAttribute(
        "data-model-category",
        "diffusion_models",
      );
      const checkpointOptions = await page.locator("#rookieui-img2img-checkpoint option").evaluateAll((options) =>
        options.map((option) => option.value),
      );
      expect(checkpointOptions).toEqual(diffusionModelOptions);
      await expect(page.locator("#rookieui-img2img-checkpoint")).toHaveValue(diffusionProfileDefaults[row.id]);
    } else {
      await expect(page.locator("#rookieui-img2img-checkpoint")).toHaveAttribute("data-model-category", "checkpoints");
    }
  }
  await page.locator("#rookieui-tab-queue").click();
  await page.locator("#rookieui-tab-img2img").click();
  await expect(page.locator("#rookieui-img2img-clip-skip")).toBeEnabled();
  await expect(page.locator("#rookieui-img2img-clip-skip-slider")).toBeEnabled();

  await page.locator("#rookieui-tab-txt2img").click();
  await page.locator("#rookieui-preset").selectOption("sd15");
  await expect(page.locator("#rookieui-txt2img-generation-section #rookieui-advanced-controls")).toHaveCount(0);
  await expect(page.locator(".rookieui-shell__workspace-column:has(> #rookieui-txt2img-generation-section) #rookieui-advanced-controls")).toHaveCount(1);
  await expect(page.locator("#rookieui-advanced-controls")).toHaveClass(/rookieui-shell__section/);
  await expect(page.locator("#rookieui-advanced-controls")).toHaveClass(/rookieui-shell__hires--integrated/);
  await expect(page.locator("#rookieui-advanced-controls .rookieui-shell__hires-toggle")).toBeVisible();
  await expect(page.locator("#rookieui-advanced-controls .rookieui-shell__hires-toggle")).toHaveText("");
  await expect(page.locator("#rookieui-advanced-controls .rookieui-shell__hires-caret svg")).toHaveCSS("width", "14px");
  await expect(page.locator("#rookieui-advanced-controls")).not.toContainText(
    "Second latent pass with bounded rookie-safe defaults.",
  );
  await page.locator("#rookieui-advanced-controls").evaluate((details) => {
    details.open = true;
  });
  await page.locator("#rookieui-prompt").fill("e2e sunset skyline");
  await page.locator("#rookieui-batch-count").fill("2");
  await expect(page.locator("#rookieui-batch-count-slider")).toHaveValue("2");
  await page.locator("#rookieui-txt2img-workspace-tab-checkpoints").click();
  await expect(page.locator("#rookieui-txt2img-checkpoint-item-0")).toHaveCount(0);
  await page.locator("#rookieui-txt2img-checkpoint-item-select").selectOption("realvisxl.safetensors");
  await page.locator("#rookieui-txt2img-checkpoint-item-apply").click();
  await expect(page.locator("#rookieui-checkpoint")).toHaveValue("realvisxl.safetensors");
  await page.locator("#rookieui-txt2img-workspace-tab-textual-inversion").click();
  await expect(page.locator("#rookieui-txt2img-embedding-item-0")).toHaveCount(0);
  await page.locator("#rookieui-txt2img-embedding-item-select").selectOption("badhandv4.pt");
  await page.locator("#rookieui-txt2img-embedding-item-apply").click();
  await expect(page.locator("#rookieui-prompt")).toHaveValue(/embedding:badhandv4\.pt/);
  await expect(page.locator("#rookieui-prompt-counter")).not.toHaveText("0/75");
  await page.locator("#rookieui-txt2img-workspace-tab-lora").click();
  await expect(page.locator("#rookieui-txt2img-lora-item-0")).toHaveCount(0);
  await page.locator("#rookieui-txt2img-lora-item-select").selectOption("detail_tweaker.safetensors");
  await page.locator("#rookieui-txt2img-lora-item-apply").click();
  await page.locator("#rookieui-lora-strength-model").fill("0.9");
  await page.locator("#rookieui-lora-strength-clip").fill("0.7");
  await page.locator("#rookieui-txt2img-workspace-tab-generation").click();
  await page.locator("#rookieui-txt2img-controlnet-section").evaluate((details) => {
    details.open = true;
  });
  await expect(page.locator("#rookieui-txt2img-controlnet-run-preprocessor-0")).toBeVisible();
  await expect(page.locator("#rookieui-txt2img-controlnet-run-preprocessor-0")).toHaveAttribute(
    "title",
    "Run Preprocessor",
  );
  await expect(
    page.locator("#rookieui-txt2img-controlnet-run-preprocessor-0 .rookieui-shell__mini-action-icon svg"),
  ).toHaveAttribute("data-icon", "bolt");
  await expect(
    page.locator("#rookieui-txt2img-controlnet-preview-stage-0 .rookieui-shell__controlnet-preview-placeholder-icon svg"),
  ).toHaveAttribute("data-icon", "upload");
  await expect(
    page.locator("#rookieui-txt2img-controlnet-preview-upload-action-0 .rookieui-shell__mini-action-icon svg"),
  ).toHaveAttribute("data-icon", "folder");
  await expect(
    page.locator("#rookieui-txt2img-controlnet-preview-remove-action-0 .rookieui-shell__mini-action-icon svg"),
  ).toHaveAttribute("data-icon", "trash");
  await expect(page.locator("#rookieui-txt2img-controlnet-image-upload-button-0")).toBeHidden();
  const txt2imgControlNetRowLayout = await page.evaluate(() => {
    const moduleSelect = document.querySelector("#rookieui-txt2img-controlnet-module-0");
    const runButton = document.querySelector("#rookieui-txt2img-controlnet-run-preprocessor-0");
    const modelSelect = document.querySelector("#rookieui-txt2img-controlnet-model-0");
    const weightField = document.querySelector("#rookieui-txt2img-controlnet-weight-field-0");
    const timestepField = document.querySelector("#rookieui-txt2img-controlnet-timestep-range-field-0");
    const moduleRect = moduleSelect?.getBoundingClientRect();
    const runRect = runButton?.getBoundingClientRect();
    const modelRect = modelSelect?.getBoundingClientRect();
    const weightRect = weightField?.getBoundingClientRect();
    const timestepRect = timestepField?.getBoundingClientRect();
    return {
      moduleLeft: moduleRect?.left ?? 0,
      runLeft: runRect?.left ?? 0,
      modelLeft: modelRect?.left ?? 0,
      moduleMiddle: (moduleRect?.top ?? 0) + (moduleRect?.height ?? 0) / 2,
      runMiddle: (runRect?.top ?? 0) + (runRect?.height ?? 0) / 2,
      moduleBottom: moduleRect?.bottom ?? 0,
      modelTop: modelRect?.top ?? 0,
      moduleHeight: moduleRect?.height ?? 0,
      modelHeight: modelRect?.height ?? 0,
      weightWidth: weightRect?.width ?? 0,
      timestepWidth: timestepRect?.width ?? 0,
    };
  });
  expect(txt2imgControlNetRowLayout.moduleLeft).toBeLessThan(txt2imgControlNetRowLayout.runLeft);
  expect(Math.abs(txt2imgControlNetRowLayout.runMiddle - txt2imgControlNetRowLayout.moduleMiddle)).toBeLessThanOrEqual(2);
  expect(txt2imgControlNetRowLayout.modelTop).toBeGreaterThan(txt2imgControlNetRowLayout.moduleBottom);
  expect(Math.abs(txt2imgControlNetRowLayout.moduleHeight - txt2imgControlNetRowLayout.modelHeight)).toBeLessThanOrEqual(
    2,
  );
  expect(Math.abs(txt2imgControlNetRowLayout.weightWidth - txt2imgControlNetRowLayout.timestepWidth)).toBeLessThanOrEqual(
    2,
  );
  await page.locator("#rookieui-cfg-scale").fill("7.25");
  await page.locator("#rookieui-hires-enabled").check();
  await page.locator("#rookieui-hires-scale").fill("1.8");
  await page.locator("#rookieui-hires-denoise").fill("0.45");
  await page.locator("#rookieui-hires-steps").fill("12");
  await page.locator("#rookieui-txt2img-form").evaluate((form) => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("e2e-prompt-123");
  const txt2imgRequests = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img);
  expect(txt2imgRequests).toHaveLength(1);
  expect(txt2imgRequests[0]).toMatchObject({
    prompt: "e2e sunset skyline, embedding:badhandv4.pt",
    cfg_scale: 7.25,
    dtype_profile: "automatic",
    batch_count: 2,
    hires_enabled: true,
    hires_scale: 1.8,
    hires_denoise: 0.45,
    hires_steps: 12,
    lora_name: "detail_tweaker.safetensors",
    lora_strength_model: 0.9,
    lora_strength_clip: 0.7,
  });
  await page.locator("#rookieui-tab-img2img").click();
  await expect(page.locator("#rookieui-pane-txt2img")).toBeHidden();
  await expect(page.locator("#rookieui-pane-img2img")).toBeVisible();
  await expect(page.locator("#rookieui-pane-txt2img")).toHaveAttribute("hidden", "");
  await expect(page.locator("#rookieui-img2img-source-canvas-stage")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-source-canvas-stage")).toHaveAttribute("data-interaction-mode", "upload");
  await expect(page.locator("#rookieui-img2img-source-canvas-stage")).toHaveAttribute("aria-label", "Upload source image");
  await expect(
    page.locator("#rookieui-img2img-image-dropzone .rookieui-shell__canvas-upload-placeholder-text"),
  ).toHaveText("Upload Img2Img source image");
  const sourceStageRouting = await page.evaluate(() => {
    const stage = document.getElementById("rookieui-img2img-source-canvas-stage");
    const input = document.getElementById("rookieui-img2img-image-file");
    const sourceValueInput =
      document.getElementById("rookieui-image-data") ?? document.getElementById("rookieui-image-asset");
    let clickCount = 0;
    const originalClick = input.click.bind(input);
    input.click = () => {
      clickCount += 1;
    };
    stage.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    if (sourceValueInput) {
      sourceValueInput.value =
        sourceValueInput.id === "rookieui-image-data" ? "data:image/png;base64,c291cmNl" : "img2img-stage-source";
      sourceValueInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const interactionModeAfterBind = stage.dataset.interactionMode;
    const ariaLabelAfterBind = stage.getAttribute("aria-label");
    stage.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.click = originalClick;
    return {
      clickCount,
      interactionModeAfterBind,
      ariaLabelAfterBind,
    };
  });
  expect(sourceStageRouting.clickCount).toBe(1);
  expect(sourceStageRouting.interactionModeAfterBind).toBe("edit");
  expect(sourceStageRouting.ariaLabelAfterBind).toBe("Img2Img source canvas editing surface");
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await expect(page.locator("#rookieui-img2img-source-upload .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "folder");
  await expect(page.locator("#rookieui-img2img-source-remove .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "trash");
  await expect(page.locator("#rookieui-img2img-source-reset .rookieui-shell__mini-action-icon svg")).toHaveAttribute("data-icon", "reset");
  await expect(page.locator("#rookieui-img2img-source-brush-toggle")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-source-brush-width")).toHaveValue("25");
  await expect(page.locator("#rookieui-img2img-source-brush-opacity")).toHaveValue("100");
  await expect(page.locator("#rookieui-img2img-source-brush-softness")).toHaveValue("0");
  await expect(page.locator("#rookieui-img2img-source-undo")).toBeDisabled();
  await expect(page.locator("#rookieui-img2img-source-redo")).toBeDisabled();
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await page.locator("#rookieui-img2img-source-fullscreen").click();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        document.fullscreenElement?.classList?.contains("rookieui-shell__canvas-upload-surface") ?? false,
      ),
    )
    .toBe(true);
  await expect(page.locator("#rookieui-img2img-status")).toContainText("entered fullscreen mode");
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await page.locator("#rookieui-img2img-source-fullscreen").click();
  await expect
    .poll(async () => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  await expect(page.locator("#rookieui-img2img-status")).toContainText("exited fullscreen mode");
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await page.locator("#rookieui-img2img-source-remove").click();
  await expect(page.locator("#rookieui-img2img-source-canvas-stage")).toHaveAttribute("data-interaction-mode", "upload");
  await expect(page.locator("#rookieui-img2img-source-undo")).toBeEnabled();
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await page.locator("#rookieui-img2img-source-undo").click();
  await expect(page.locator("#rookieui-img2img-source-canvas-stage")).toHaveAttribute("data-interaction-mode", "edit");
  await expect(page.locator("#rookieui-img2img-source-redo")).toBeEnabled();
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await page.locator("#rookieui-img2img-source-redo").click();
  await expect(page.locator("#rookieui-img2img-source-canvas-stage")).toHaveAttribute("data-interaction-mode", "upload");
  await page.locator("#rookieui-img2img-preset").selectOption("sd15");
  await page.locator("#rookieui-img2img-workspace-tab-lora").click();
  await expect(page.locator("#rookieui-img2img-lora-item-0")).toHaveCount(0);
  await page.locator("#rookieui-img2img-lora-item-select").selectOption("detail_tweaker.safetensors");
  await page.locator("#rookieui-img2img-lora-item-apply").click();
  await page.locator("#rookieui-img2img-workspace-tab-generation").click();
  await page.locator("#rookieui-img2img-controlnet-section").evaluate((details) => {
    details.open = true;
  });
  const img2imgRunPreprocessorButton = page.locator("#rookieui-img2img-controlnet-run-preprocessor-0");
  await expect(img2imgRunPreprocessorButton).toBeHidden();
  await expect(page.locator("#rookieui-img2img-controlnet-preview-upload-action-0")).toBeVisible();
  await page.locator("#rookieui-img2img-controlnet-preview-stage-0").hover();
  await expect(page.locator("#rookieui-img2img-controlnet-preview-upload-action-0")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-controlnet-source-0-brush-toggle")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-controlnet-source-0-brush-width")).toHaveValue("25");
  await expect(page.locator("#rookieui-img2img-controlnet-source-0-brush-opacity")).toHaveValue("100");
  await expect(page.locator("#rookieui-img2img-controlnet-source-0-brush-softness")).toHaveValue("0");
  await expect(
    page.locator("#rookieui-img2img-controlnet-run-preprocessor-0 .rookieui-shell__mini-action-icon svg"),
  ).toHaveAttribute("data-icon", "bolt");
  await expect(page.locator("#rookieui-img2img-controlnet-preview-stage-0")).toHaveAttribute(
    "data-interaction-mode",
    "upload",
  );
  const controlNetStageRouting = await page.evaluate(() => {
    const stage = document.getElementById("rookieui-img2img-controlnet-preview-stage-0");
    const input = document.getElementById("rookieui-img2img-controlnet-preview-image-upload-0");
    const imageData =
      document.getElementById("rookieui-img2img-controlnet-image-data-0") ??
      document.getElementById("rookieui-img2img-controlnet-image-asset-0");
    let clickCount = 0;
    const originalClick = input.click.bind(input);
    input.click = () => {
      clickCount += 1;
    };
    stage.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    if (imageData) {
      imageData.value =
        imageData.id === "rookieui-img2img-controlnet-image-data-0"
          ? "data:image/png;base64,Y250cmwtc291cmNl"
          : "controlnet-stage-source";
      imageData.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const interactionModeAfterBind = stage.dataset.interactionMode;
    stage.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    stage.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.click = originalClick;
    return {
      clickCount,
      interactionModeAfterBind,
    };
  });
  expect(controlNetStageRouting.clickCount).toBe(1);
  expect(controlNetStageRouting.interactionModeAfterBind).toBe("edit");
  await page.locator("#rookieui-img2img-controlnet-image-data-0").evaluate((input) => {
    input.value = "data:image/png;base64,aW1hZ2UtY29udHJvbA==";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(img2imgRunPreprocessorButton).toBeVisible();
  await expect(img2imgRunPreprocessorButton).toHaveAttribute("title", "Run Preprocessor");
  // CRITICAL: this mock pins preprocessor output routing to generated-preview lane; source field must remain immutable.
  await page.evaluate(() => {
    if (window.__ROOKIEUI_ORIGINAL_FETCH__) {
      return;
    }
    window.__ROOKIEUI_ORIGINAL_FETCH__ = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input?.url ?? "";
      if (url.includes("/rookieui/controlnet/detect")) {
        return new Response(JSON.stringify({ images: ["data:image/png;base64,cHJldmlldy1pbWFnZQ=="] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return window.__ROOKIEUI_ORIGINAL_FETCH__(input, init);
    };
  });
  await page.locator("#rookieui-img2img-controlnet-module-0").selectOption("depth");
  await page.locator("#rookieui-img2img-controlnet-allow-preview-0").check();
  const sourceBeforeRun = await page.locator("#rookieui-img2img-controlnet-image-data-0").inputValue();
  await img2imgRunPreprocessorButton.click();
  await expect(page.locator("#rookieui-img2img-controlnet-preview-generated-lane-0")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-controlnet-preview-dual-pane-0")).toHaveAttribute(
    "data-generated-visible",
    "true",
  );
  await expect(page.locator("#rookieui-img2img-controlnet-image-data-0")).toHaveValue(sourceBeforeRun);
  await page.locator("#rookieui-img2img-controlnet-allow-preview-0").uncheck();
  await expect(page.locator("#rookieui-img2img-controlnet-preview-generated-lane-0")).toBeHidden();
  await expect(page.locator("#rookieui-img2img-controlnet-preview-dual-pane-0")).toHaveAttribute(
    "data-generated-visible",
    "false",
  );
  await page.evaluate(() => {
    if (!window.__ROOKIEUI_ORIGINAL_FETCH__) {
      return;
    }
    window.fetch = window.__ROOKIEUI_ORIGINAL_FETCH__;
    delete window.__ROOKIEUI_ORIGINAL_FETCH__;
  });
  await page.locator("#rookieui-img2img-controlnet-preview-stage-0").hover();
  await page.locator("#rookieui-img2img-controlnet-preview-remove-action-0").click();
  await expect(img2imgRunPreprocessorButton).toBeHidden();
  await page.locator("#rookieui-img2img-controlnet-preview-stage-0").hover();
  await page.locator("#rookieui-img2img-controlnet-preview-undo-action-0").click();
  await expect(img2imgRunPreprocessorButton).toBeVisible();
  await page.locator("#rookieui-img2img-controlnet-preview-stage-0").hover();
  await page.locator("#rookieui-img2img-controlnet-preview-redo-action-0").click();
  await expect(img2imgRunPreprocessorButton).toBeHidden();
  await page.locator("#rookieui-tab-txt2img").click();
  await page.locator("#rookieui-txt2img-controlnet-section").evaluate((details) => {
    details.open = true;
  });
  await expect(page.locator("#rookieui-txt2img-controlnet-run-preprocessor-0")).toBeVisible();
  await page.locator("#rookieui-tab-img2img").click();
  const img2imgModes = await page.locator("#rookieui-img2img-mode option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(img2imgModes).toEqual(["img2img", "sketch", "inpaint", "inpaint_sketch", "inpaint_upload", "batch"]);
  await page.locator("#rookieui-img2img-generation-mode-batch").click();
  await expect(page.locator("#rookieui-img2img-mode")).toHaveValue("batch");
  await expect(page.locator("#rookieui-img2img-batch-pane")).toBeVisible();
  await expect(page.locator("#rookieui-img2img-generation-mode-edit")).toHaveCount(0);
  await page.locator("#rookieui-img2img-preset").selectOption("qwen_image_edit");
  await expect(page.locator("#rookieui-img2img-mode")).toHaveValue("img2img");
  await expect.poll(async () => page.locator("#rookieui-img2img-mask-editor").evaluate((node) => node.hidden)).toBe(true);
  await expect.poll(async () => page.locator("#rookieui-img2img-mask-dropzone").evaluate((node) => node.hidden)).toBe(true);
  await expect(page.locator("#rookieui-mask-asset")).toBeDisabled();
  await expect(page.locator("#rookieui-img2img-mask-file")).toBeDisabled();
  await expect(page.locator("#rookieui-img2img-mode-note")).toContainText("Image-edit profile: source image required");
  const integratedPresetValues = await page.locator("#rookieui-img2img-preset option").evaluateAll((options) =>
    options.map((option) => option.value),
  );
  expect(integratedPresetValues).toContain("qwen_image_edit");
  expect(integratedPresetValues).toContain("flux_kontext_dev_edit");
  await expect(page.locator("#rookieui-img2img-edit-megapixels")).toBeEnabled();
  await expect(page.locator("#rookieui-img2img-width")).toBeDisabled();
  await expect(page.locator("#rookieui-denoise-strength")).toBeDisabled();
  await expect(page.locator("#rookieui-img2img-reference-section")).toBeVisible();
  await expect.poll(async () => page.locator("#rookieui-img2img-reference-card-2").evaluate((node) => node.hidden)).toBe(true);
  await expect.poll(async () => page.locator("#rookieui-img2img-reference-card-3").evaluate((node) => node.hidden)).toBe(true);
  await expect(page.locator("#rookieui-img2img-generation-mode-inpaint")).toBeDisabled();
  await expect(page.locator("#rookieui-img2img-generation-mode-batch")).toBeDisabled();
  await page.locator("#rookieui-img2img-preset").selectOption("flux_kontext_dev_edit");
  await expect.poll(async () => page.locator("#rookieui-img2img-reference-card-2").evaluate((node) => node.hidden)).toBe(false);
  await expect.poll(async () => page.locator("#rookieui-img2img-reference-card-3").evaluate((node) => node.hidden)).toBe(false);
  await expect(page.locator("#rookieui-img2img-reference-note")).toContainText("Add up to 2 more");
  await page.evaluate(() => {
    const assignInputValue = (id, value) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    assignInputValue("rookieui-image-asset", "e2e-edit-reference-1");
    assignInputValue("rookieui-img2img-reference-asset-2", "e2e-edit-reference-2");
    assignInputValue("rookieui-img2img-reference-asset-3", "e2e-edit-reference-3");
    const mainReferenceRadio = document.getElementById("rookieui-img2img-reference-main-2");
    mainReferenceRadio.checked = true;
    mainReferenceRadio.dispatchEvent(new Event("change", { bubbles: true }));
    document.getElementById("rookieui-img2img-form").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(async () => page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img.length)).toBe(1);
  const imageEditRequests = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img);
  expect(imageEditRequests[0]).toMatchObject({
    mode: "img2img",
    profile: "flux_kontext_dev_edit",
    image_asset: "e2e-edit-reference-1",
    reference_images: [
      { image_asset: "e2e-edit-reference-1" },
      { image_asset: "e2e-edit-reference-2" },
      { image_asset: "e2e-edit-reference-3" },
    ],
    main_reference_index: 2,
  });
  expect("mask_asset" in imageEditRequests[0]).toBe(false);
  expect("mask_data" in imageEditRequests[0]).toBe(false);
  await page.evaluate(() => {
    window.__ROOKIEUI_E2E_REQUESTS__.img2img.length = 0;
  });
  await page.locator("#rookieui-img2img-generation-mode-img2img").click();
  await expect(page.locator("#rookieui-img2img-mode")).toHaveValue("img2img");
  await page.locator("#rookieui-img2img-preset").selectOption("sd15");
  await expect.poll(async () => page.locator("#rookieui-img2img-mask-editor").evaluate((node) => node.hidden)).toBe(false);
  await expect.poll(async () => page.locator("#rookieui-img2img-mask-dropzone").evaluate((node) => node.hidden)).toBe(false);
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  await expect(page.locator("#rookieui-img2img-mode")).toHaveValue("inpaint");
  await page.locator("#rookieui-image-asset").fill("e2e-source-image");
  await page.locator("#rookieui-mask-asset").fill("e2e-mask-image");
  await expect(page.locator("#rookieui-img2img-generation-section #rookieui-img2img-hires-controls")).toHaveCount(0);
  await expect(page.locator(".rookieui-shell__workspace-column:has(> #rookieui-img2img-generation-section) #rookieui-img2img-hires-controls")).toHaveCount(1);
  await expect(page.locator("#rookieui-img2img-hires-controls")).toHaveClass(/rookieui-shell__section/);
  await expect(page.locator("#rookieui-img2img-hires-controls")).toHaveClass(/rookieui-shell__hires--integrated/);
  await expect(page.locator("#rookieui-img2img-hires-controls .rookieui-shell__hires-toggle")).toBeVisible();
  await page.locator("#rookieui-img2img-cfg-scale").fill("6.5");
  await page.locator("#rookieui-denoise-strength").fill("0.65");
  await page.locator("#rookieui-img2img-hires-enabled").check();
  await page.locator("#rookieui-img2img-hires-controls").evaluate((details) => {
    details.open = true;
  });
  await page.locator("#rookieui-img2img-hires-scale").fill("1.7");
  await page.locator("#rookieui-img2img-hires-steps").fill("10");
  await page.locator("#rookieui-img2img-hires-denoise").fill("0.4");
  await page.locator("#rookieui-img2img-form").evaluate((form) => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#rookieui-img2img-status")).toContainText("e2e-img2img-456");
  const img2imgRequests = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img);
  expect(img2imgRequests).toHaveLength(1);
  expect(img2imgRequests[0]).toMatchObject({
    mode: "inpaint",
    image_asset: "e2e-source-image",
    mask_asset: "e2e-mask-image",
    dtype_profile: "automatic",
    cfg_scale: 6.5,
    denoise_strength: 0.65,
    hires_enabled: true,
    hires_scale: 1.7,
    hires_steps: 10,
    hires_denoise: 0.4,
    lora_name: "detail_tweaker.safetensors",
  });
  await page.locator("#rookieui-tab-txt2img").click();
  await expect(page.locator("#rookieui-cfg-scale")).toHaveValue("7.25");
  await page.locator("#rookieui-tab-img2img").click();
  await expect(page.locator("#rookieui-img2img-mode")).toHaveValue("inpaint");
  await page.locator("#rookieui-tab-pnginfo").click();
  await expect(page.locator("#rookieui-pane-pnginfo")).toBeVisible();
  const pngInfoPreviewIsFirstLeftSection = await page.evaluate(() => {
    const leftColumn = document.querySelector(
      "#rookieui-pane-pnginfo .rookieui-shell__workspace-grid--pnginfo .rookieui-shell__workspace-column",
    );
    const firstSection = leftColumn?.firstElementChild;
    return Boolean(firstSection?.querySelector("#rookieui-pnginfo-preview"));
  });
  expect(pngInfoPreviewIsFirstLeftSection).toBe(true);
  const pngInfoLayout = await page.evaluate(() => {
    const previewSection = document.querySelector("#rookieui-pnginfo-preview")?.closest("section");
    const metadataSection = document.querySelector("#rookieui-pnginfo-metadata")?.closest("section");
    const previewRect = previewSection?.getBoundingClientRect();
    const metadataRect = metadataSection?.getBoundingClientRect();
    const topDelta = Math.abs((previewRect?.top ?? 0) - (metadataRect?.top ?? 0));
    return {
      previewWidth: Math.round(previewRect?.width ?? 0),
      metadataWidth: Math.round(metadataRect?.width ?? 0),
      previewLeft: Math.round(previewRect?.left ?? 0),
      metadataLeft: Math.round(metadataRect?.left ?? 0),
      topDelta,
    };
  });
  expect(pngInfoLayout.previewWidth).toBeGreaterThanOrEqual(280);
  expect(pngInfoLayout.metadataWidth).toBeGreaterThanOrEqual(280);
  if (pngInfoLayout.topDelta <= 20) {
    expect(pngInfoLayout.previewLeft).toBeLessThan(pngInfoLayout.metadataLeft);
  }
  await expect(page.locator("#rookieui-pnginfo-input")).toHaveCount(0);
  await expect(page.locator("#rookieui-pnginfo-submit")).toHaveCount(0);
  const pngApplyHeights = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("#rookieui-pnginfo-apply-rail .rookieui-shell__button--apply"));
    return buttons.map((button) => Math.round(button.getBoundingClientRect().height));
  });
  expect(pngApplyHeights).toHaveLength(2);
  expect(Math.max(...pngApplyHeights)).toBe(36);
  expect(Math.min(...pngApplyHeights)).toBe(36);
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
  await expect(page.locator("#rookieui-prompt")).toHaveValue("e2e imported prompt");
  await expect(page.locator("#rookieui-width")).toHaveValue("768");
  await page.locator("#rookieui-tab-pnginfo").click();
  await expect(page.locator("#rookieui-pnginfo-unsupported")).toContainText("ENSD");
  await expect(page.locator("#rookieui-pnginfo-metadata")).toContainText("e2e imported prompt");
  await expect(page.locator("#rookieui-pnginfo-metadata")).toContainText("e2e imported negative");
  await page.locator("#rookieui-tab-queue").click();
  await expect(page.locator("#rookieui-queue-remaining")).toContainText("1");
  await page.locator("#rookieui-reuse-img2img-0").click();
  await expect(page.locator("#rookieui-queue-status")).toContainText("Applied history-image.png to img2img");
  await page.locator("#rookieui-tab-img2img").click();
  await expect(page.locator("#rookieui-image-asset")).toHaveValue("history-image.png");
  await page.locator("#rookieui-tab-extras").click();
  await expect(page.locator("#rookieui-pane-extras")).toBeVisible();
  await page.locator("#rookieui-extras-mode-single").click();
  await expect(page.locator("#rookieui-extras-single-pane")).toBeVisible();
  await page.setInputFiles("#rookieui-extras-single-file", {
    name: "extras.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await page.locator("#rookieui-extras-submit").click();
  await expect(page.locator("#rookieui-extras-status")).toContainText("Generated 1 extras output");
  await expect(page.locator("#rookieui-extras-status")).toContainText("PIL Lanczos fallback");
  await expect(page.locator("#rookieui-extras-status")).toContainText("gfpgan: unavailable");
  const extrasRequests = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.extras);
  expect(extrasRequests).toHaveLength(1);
  expect(extrasRequests[0].mode).toBe("single_image");
  await expect(page.locator(".rookieui-shell__footer")).toContainText("host: standalone-web");
});

test("keeps Krea and Flux.2 template LoRAs explicitly opt-in", async ({ page }) => {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await page.locator("#rookieui-txt2img-workspace-tab-lora").click();

  await page.locator("#rookieui-preset").selectOption("krea2_turbo");
  await expect(page.locator("#rookieui-template-lora-name")).toHaveValue("Krea/krea2_darkbrush.safetensors");
  await expect(page.locator("#rookieui-template-lora-enabled")).not.toBeChecked();
  await expect(page.locator("#rookieui-template-lora-strength")).toHaveValue("0.8");
  await expect(page.locator("#rookieui-template-lora-trigger-word")).toHaveValue("monochrome ink wash style");
  await expect(page.locator("#rookieui-template-lora-strength")).toBeDisabled();
  await page.locator("#rookieui-template-lora-enabled").check();
  await expect(page.locator("#rookieui-template-lora-strength")).toBeEnabled();
  await expect(page.locator("#rookieui-template-lora-trigger-word")).toBeEnabled();

  await page.locator("#rookieui-preset").selectOption("flux2_dev");
  await expect(page.locator("#rookieui-template-lora-enabled")).not.toBeChecked();
  await expect(page.locator("#rookieui-steps")).toHaveValue("20");
  await page.locator("#rookieui-template-lora-enabled").check();
  await expect(page.locator("#rookieui-steps")).toHaveValue("8");
  await expect(page.locator("#rookieui-steps-slider")).toHaveValue("8");
  await page.locator("#rookieui-template-lora-enabled").uncheck();
  await expect(page.locator("#rookieui-steps")).toHaveValue("20");
});

test("keeps Krea prompt enhancement truthful across payload and profile transitions", async ({ page }) => {
  await page.goto("test-harness.html");
  const enhancement = page.locator("#rookieui-prompt-enhancement-enabled");

  await page.locator("#rookieui-preset").selectOption("krea2_turbo");
  await page.locator("#rookieui-prompt").fill("Krea enhancement state transition");
  await expect(enhancement).toBeVisible();
  await expect(enhancement).toBeEnabled();
  await expect(enhancement).toBeChecked();

  await enhancement.uncheck();
  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123");
  let request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
  expect(request.profile).toBe("krea2_turbo");
  expect(request.prompt_enhancement_enabled).toBe(false);

  await page.locator("#rookieui-tab-queue").click();
  await page.locator("#rookieui-tab-txt2img").click();
  await expect(enhancement).toBeVisible();
  await expect(enhancement).toBeEnabled();
  await expect(enhancement).not.toBeChecked();

  await page.locator("#rookieui-preset").selectOption("ernie_image");
  await expect(enhancement).toBeVisible();
  await expect(enhancement).toBeEnabled();
  await expect(enhancement).toBeChecked();

  await page.locator("#rookieui-preset").selectOption("sdxl");
  await expect(enhancement).toBeHidden();
  await expect(enhancement).toBeDisabled();
  await expect(enhancement).not.toBeChecked();
  await page.locator("#rookieui-txt2img-submit").click();
  request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
  expect(request.profile).toBe("sdxl");
  expect(request.prompt_enhancement_enabled).toBe(false);

  await page.locator("#rookieui-preset").selectOption("krea2_turbo");
  await expect(enhancement).toBeVisible();
  await expect(enhancement).toBeEnabled();
  await expect(enhancement).toBeChecked();
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-tab-txt2img").click();
  await expect(enhancement).toBeChecked();
  await page.locator("#rookieui-txt2img-submit").click();
  request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
  expect(request.profile).toBe("krea2_turbo");
  expect(request.prompt_enhancement_enabled).toBe(true);
});

test("submits Qwen Image 2.1 with encoded negative prompt and separate model selectors", async ({ page }) => {
  await page.goto("test-harness.html");
  await page.locator("#rookieui-preset").selectOption("qwen_image_21");
  await expect(page.locator("#rookieui-checkpoint")).toHaveValue("qwen_image_2.1_int8_convrot.safetensors");
  await expect(page.locator("#rookieui-vae")).toHaveValue("qwen_image_2.1_vae_bf16.safetensors");
  await expect(page.locator("#rookieui-steps")).toHaveValue("25");
  await expect(page.locator("#rookieui-cfg-scale")).toHaveValue("1");
  await expect(page.locator("#rookieui-negative-prompt")).toBeVisible();
  await page.locator("#rookieui-prompt").fill("synthetic 2.1 scene");
  await page.locator("#rookieui-negative-prompt").fill("synthetic unwanted detail");
  await page.locator("#rookieui-width").fill("1024");
  await page.locator("#rookieui-height").fill("768");
  await page.locator("#rookieui-seed").fill("42");
  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123");
  const request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
  expect(request).toMatchObject({
    profile: "qwen_image_21",
    prompt: "synthetic 2.1 scene",
    negative_prompt: "synthetic unwanted detail",
    checkpoint_name: "qwen_image_2.1_int8_convrot.safetensors",
    vae_name: "qwen_image_2.1_vae_bf16.safetensors",
    width: 1024,
    height: 768,
    seed: 42,
  });
  await page.locator("#rookieui-preset").selectOption("qwen_image");
  await expect(page.locator("#rookieui-checkpoint")).toHaveValue("qwen_image_2512_fp8_e4m3fn.safetensors");
});

test("shows Qwen Image 2.1 missing-host-node feedback", async ({ page }) => {
  await page.goto("test-harness.html?qwen21MissingNode=1");
  await page.locator("#rookieui-preset").selectOption("qwen_image_21");
  await page.locator("#rookieui-prompt").fill("synthetic scene");
  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("TextEncodeQwenImage21");
});

test("hides and never sends an unsupported scheduler and negative prompt across specialized profile transitions", async ({ page }) => {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");

  await page.locator("#rookieui-preset").selectOption("sd15");
  await page.locator("#rookieui-prompt").fill("effective parameter transition");
  await page.locator("#rookieui-negative-prompt").fill("stale negative value");
  await page.locator("#rookieui-scheduler").selectOption("normal");
  await expect(page.locator("#rookieui-negative-prompt")).toBeVisible();
  await expect(page.locator("#rookieui-scheduler")).toBeVisible();

  await page.locator("#rookieui-preset").selectOption("flux2_dev");
  await expect(page.locator("#rookieui-negative-prompt")).toBeHidden();
  await expect(page.locator("#rookieui-negative-prompt")).toBeDisabled();
  await expect(page.locator("#rookieui-negative-prompt")).toHaveValue("stale negative value");
  await expect(page.locator("#rookieui-scheduler")).toBeHidden();
  await expect(page.locator("#rookieui-scheduler")).toBeDisabled();
  await expect(page.locator("#rookieui-scheduler")).toHaveValue("");

  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123");
  const request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
  expect(request.negative_prompt).toBe("");
  expect(request.scheduler_name).toBe("");

  await page.locator("#rookieui-preset").selectOption("sd15");
  await expect(page.locator("#rookieui-negative-prompt")).toBeVisible();
  await expect(page.locator("#rookieui-negative-prompt")).toBeEnabled();
  await expect(page.locator("#rookieui-negative-prompt")).toHaveValue("stale negative value");
  await expect(page.locator("#rookieui-scheduler")).toBeVisible();
  await expect(page.locator("#rookieui-scheduler")).toBeEnabled();
  await expect(page.locator("#rookieui-scheduler")).toHaveValue("normal");
});

test("requires explicit preprocessed-map acknowledgement for Z-Image depth input", async ({ page }) => {
  await page.goto("test-harness.html");
  await page.locator("#rookieui-preset").selectOption("z_image_turbo");
  await page.locator("#rookieui-prompt").fill("prepared depth control map");
  await page.locator("#rookieui-txt2img-controlnet-section").evaluate((details) => {
    details.open = true;
  });

  const modelSelect = page.locator("#rookieui-txt2img-controlnet-model-0");
  await expect(modelSelect.locator('option[value="Z-Image/Z-Image-Turbo-Fun-Controlnet-Union.safetensors"]')).toHaveCount(1);
  await modelSelect.selectOption("Z-Image/Z-Image-Turbo-Fun-Controlnet-Union.safetensors");
  await page.locator("#rookieui-txt2img-controlnet-module-0").selectOption("depth");

  const acknowledgement = page.locator("#rookieui-txt2img-controlnet-preprocessed-control-map-0");
  await expect(acknowledgement).toBeVisible();
  await expect(acknowledgement).toBeEnabled();
  await expect(acknowledgement).not.toBeChecked();
  await expect(page.locator("#rookieui-txt2img-controlnet-run-preprocessor-0")).toBeHidden();
  await acknowledgement.check();
  await page.locator("#rookieui-txt2img-controlnet-enabled-0").check();
  await page.locator("#rookieui-txt2img-controlnet-image-asset-0").fill("prepared-depth-map");

  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123");
  const request = await page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.txt2img.at(-1));
  expect(request.controlnet_units[0]).toMatchObject({
    enabled: true,
    module: "depth",
    preprocessed_control_map: true,
    image_asset: "prepared-depth-map",
  });

  await page.locator("#rookieui-txt2img-controlnet-module-0").selectOption("canny");
  await expect(acknowledgement).toBeHidden();
  await expect(acknowledgement).not.toBeChecked();
  const state = JSON.parse(await page.locator("#rookieui-controlnet-units").inputValue());
  expect(state[0].preprocessed_control_map).toBe(false);
});

test("routes txt2img preview toolbar image handoffs to target panes", async ({ page }) => {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-root")).toContainText('"hostSurfaceSupported":true', { timeout: 15000 });

  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123", { timeout: 10000 });

  await setTxt2ImgPreviewImage(page);
  await page.locator("#rookieui-txt2img-preview-extras").click();
  await expect(page.locator("#rookieui-pane-extras")).toBeVisible();
  await expect(page.locator("#rookieui-extras-single-status")).toContainText("preview-image.png");
  await expect(page.locator("#rookieui-extras-preview img")).toHaveAttribute(
    "src",
    E2E_FINAL_OUTPUT_DATA_URL,
  );

  await page.locator("#rookieui-tab-txt2img").click();
  await setTxt2ImgPreviewImage(page);
  await page.locator("#rookieui-txt2img-preview-pnginfo").click();
  await expect(page.locator("#rookieui-pane-pnginfo")).toBeVisible();
  await expect(page.locator("#rookieui-pnginfo-preview img")).toHaveAttribute(
    "src",
    E2E_FINAL_OUTPUT_DATA_URL,
  );
  await expect(page.locator("#rookieui-pnginfo-status")).toContainText("Ready to apply txt2img fields");

  await page.locator("#rookieui-tab-txt2img").click();
  await setTxt2ImgPreviewImage(page);
  await page.locator("#rookieui-txt2img-preview-img2img").click();
  await expectImg2ImgPreviewImportFields(page, { mode: "img2img" });

  await page.locator("#rookieui-tab-txt2img").click();
  await setTxt2ImgPreviewImage(page);
  await page.locator("#rookieui-txt2img-preview-inpaint").click();
  await expectImg2ImgPreviewImportFields(page, { mode: "inpaint" });
});

test("applies txt2img preview action-target handoffs with generation fields", async ({ page }) => {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-root")).toContainText('"hostSurfaceSupported":true', { timeout: 15000 });

  await page.locator("#rookieui-txt2img-submit").click();
  await expect(page.locator("#rookieui-txt2img-status")).toContainText("Completed: e2e-prompt-123", { timeout: 10000 });

  await setTxt2ImgPreviewImage(page);
  await page.locator("#rookieui-txt2img-action-target").selectOption("img2img");
  await page.locator("#rookieui-txt2img-apply-action-target").click();
  await expectImg2ImgPreviewImportFields(page, { mode: "img2img" });

  await page.locator("#rookieui-tab-txt2img").click();
  await setTxt2ImgPreviewImage(page);
  await page.locator("#rookieui-txt2img-action-target").selectOption("inpaint");
  await page.locator("#rookieui-txt2img-apply-action-target").click();
  await expectImg2ImgPreviewImportFields(page, { mode: "inpaint" });
});
