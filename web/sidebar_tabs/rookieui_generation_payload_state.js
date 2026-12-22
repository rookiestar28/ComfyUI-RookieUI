import { isMossImageProfile } from "../rookieui_moss_image_profiles.js";
import { readMossLayoutState } from "./rookieui_moss_layout.js";
import { stripUnsupportedFeatures } from "./rookieui_feature_support.js";

export function parseJsonObjectField(rawValue, fallback = {}) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return { ...fallback };
  }
  try {
    const parsed = JSON.parse(rawValue);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : { ...fallback };
  } catch (_error) {
    return { ...fallback };
  }
}

export function parseStringArrayField(rawValue) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(rawValue);
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === "string" && entry.trim()) : [];
  } catch (_error) {
    return [];
  }
}

export function parseJsonObjectArrayField(rawValue) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(rawValue);
    return Array.isArray(parsed) ? parsed.filter((entry) => entry && typeof entry === "object") : [];
  } catch (_error) {
    return [];
  }
}

export function readOptionalNumericValue(input) {
  const rawValue = String(input?.value ?? "").trim();
  return rawValue ? Number(rawValue) : null;
}

export function buildTxt2ImgPayloadFromElements(elements) {
  const payload = {
    prompt: elements.prompt.value,
    negative_prompt: elements.negativePrompt.disabled ? "" : elements.negativePrompt.value,
    profile: elements.profileState.value,
    dtype_profile: elements.lowBits.value,
    checkpoint_name: elements.checkpoint.value,
    vae_name: elements.vae.value,
    text_encoder_name: elements.textEncoder.value,
    width: Number(elements.width.value),
    height: Number(elements.height.value),
    steps: Number(elements.steps.value),
    cfg_scale: Number(elements.cfgScale.value),
    shift: readOptionalNumericValue(elements.shift),
    flux_guidance: readOptionalNumericValue(elements.fluxGuidance),
    sampler_name: elements.sampler.value,
    scheduler_name: elements.scheduler.disabled ? "" : elements.scheduler.value,
    ideogram_mode: elements.ideogramMode?.value ?? "default",
    prompt_enhancement_enabled: elements.promptEnhancementEnabled.checked,
    seed: Number(elements.seed.value),
    seed_extra: elements.seedExtra.checked,
    batch_size: Number(elements.batchSize.value),
    batch_count: Number(elements.batchCount.value),
    clip_skip: Number(elements.clipSkip.value),
    hires_enabled: elements.hiresEnabled.checked,
    hires_scale: Number(elements.hiresScale.value),
    hires_steps: Number(elements.hiresSteps.value),
    hires_denoise: Number(elements.hiresDenoise.value),
    hires_upscale_method: elements.hiresUpscaleMethod.value,
    template_lora_name: elements.templateLoraName.value,
    template_lora_enabled: elements.templateLoraEnabled.checked,
    template_lora_strength: Number(elements.templateLoraStrength.value),
    template_lora_trigger_word: elements.templateLoraTriggerWord.value,
    lora_name: elements.loraName.value,
    lora_strength_model: Number(elements.loraStrengthModel.value),
    lora_strength_clip: Number(elements.loraStrengthClip.value),
    adetailer: parseJsonObjectField(elements.adetailer?.value ?? "{}", {}),
    controlnet_units: parseJsonObjectArrayField(elements.controlnetUnits?.value ?? "[]"),
  };
  if (isMossImageProfile(payload.profile)) {
    // IMPORTANT: disabled SD controls retain their drafts. Never send those stale
    // values to the native MOSS graph after a profile switch.
    Object.assign(payload, {
      dtype_profile: "automatic", clip_skip: 1, shift: null, flux_guidance: null,
      prompt_enhancement_enabled: false, hires_enabled: false, lora_name: "",
      template_lora_name: "", template_lora_enabled: false, template_lora_trigger_word: "",
      controlnet_units: [], adetailer: {}, moss_options: { slg_enabled: elements.mossSlgEnabled.checked },
    });
    const layout = readMossLayoutState(elements);
    if (layout !== null) payload.moss_options.layout = layout;
  }
  return stripUnsupportedFeatures(payload);
}

export function buildImg2ImgPayloadFromElements(elements, imageEditReferencePayload = {}) {
  const qwen21Edit = elements.profileState.value === "qwen_image_21_edit";
  return stripUnsupportedFeatures({
    prompt: elements.prompt.value,
    negative_prompt: elements.negativePrompt.disabled ? "" : elements.negativePrompt.value,
    profile: elements.profileState.value,
    dtype_profile: qwen21Edit ? "automatic" : elements.lowBits.value,
    checkpoint_name: elements.checkpoint.value,
    vae_name: elements.vae.value,
    text_encoder_name: elements.textEncoder.value,
    image_asset: elements.imageAsset.value,
    image_data: elements.imageData.value,
    mask_asset: qwen21Edit ? "" : elements.maskAsset.value,
    mask_data: qwen21Edit ? "" : elements.maskData.value,
    reference_images: imageEditReferencePayload.referenceImages ?? [],
    main_reference_index: imageEditReferencePayload.mainReferenceIndex ?? 0,
    reference_resolution: qwen21Edit ? Number(elements.referenceResolution.value) : 0,
    output_size_mode: qwen21Edit ? elements.outputSizeMode.value : "reference",
    edit_task: qwen21Edit ? elements.editTask.value : "edit",
    mode: elements.mode.value,
    batch_images: qwen21Edit ? [] : parseStringArrayField(elements.batchImagesData?.value ?? "[]"),
    width: Number(elements.width.value),
    height: Number(elements.height.value),
    resize_mode: elements.resizeMode.value,
    steps: Number(elements.steps.value),
    cfg_scale: Number(elements.cfgScale.value),
    shift: qwen21Edit ? null : readOptionalNumericValue(elements.shift),
    flux_guidance: qwen21Edit ? null : readOptionalNumericValue(elements.fluxGuidance),
    edit_megapixels: qwen21Edit ? null : readOptionalNumericValue(elements.editMegapixels),
    sampler_name: elements.sampler.value,
    scheduler_name: elements.scheduler.disabled ? "" : elements.scheduler.value,
    prompt_enhancement_enabled: qwen21Edit ? false : elements.promptEnhancementEnabled.checked,
    seed: Number(elements.seed.value),
    seed_extra: elements.seedExtra.checked,
    batch_size: qwen21Edit ? 1 : Number(elements.batchSize.value),
    clip_skip: Number(elements.clipSkip.value),
    denoise_strength: qwen21Edit ? 1 : Number(elements.denoiseStrength.value),
    grow_mask_by: Number(elements.growMaskBy.value),
    mask_blur: Number(elements.maskBlur.value),
    inpaint_mask_mode: elements.inpaintMaskMode.value,
    inpaint_masked_content: elements.inpaintMaskedContent.value,
    inpaint_area: elements.inpaintArea.value,
    inpaint_padding: Number(elements.inpaintPadding.value),
    soft_inpainting_enabled: elements.softInpaintingEnabled.checked,
    soft_inpainting_schedule_bias: Number(elements.softInpaintingScheduleBias.value),
    soft_inpainting_preservation_strength: Number(elements.softInpaintingPreservationStrength.value),
    soft_inpainting_transition_contrast_boost: Number(elements.softInpaintingTransitionContrastBoost.value),
    soft_inpainting_mask_influence: Number(elements.softInpaintingMaskInfluence.value),
    soft_inpainting_difference_threshold: Number(elements.softInpaintingDifferenceThreshold.value),
    soft_inpainting_difference_contrast: Number(elements.softInpaintingDifferenceContrast.value),
    hires_enabled: qwen21Edit ? false : elements.hiresEnabled.checked,
    hires_scale: Number(elements.hiresScale.value),
    hires_steps: Number(elements.hiresSteps.value),
    hires_denoise: Number(elements.hiresDenoise.value),
    hires_upscale_method: elements.hiresUpscaleMethod.value,
    template_lora_name: qwen21Edit ? "" : elements.templateLoraName.value,
    lora_name: qwen21Edit ? "" : elements.loraName.value,
    lora_strength_model: Number(elements.loraStrengthModel.value),
    lora_strength_clip: Number(elements.loraStrengthClip.value),
    adetailer: qwen21Edit ? {} : parseJsonObjectField(elements.adetailer?.value ?? "{}", {}),
    controlnet_units: qwen21Edit ? [] : parseJsonObjectArrayField(elements.controlnetUnits?.value ?? "[]"),
  });
}

export function buildTxt2ImgSubmissionPayloadFromElements(elements) {
  if (isMossImageProfile(elements.profileState.value)) {
    return buildTxt2ImgPayloadFromElements(elements);
  }
  return stripUnsupportedFeatures({
    prompt: elements.prompt.value,
    negative_prompt: elements.negativePrompt.value,
    profile: elements.profileState.value,
    dtype_profile: elements.lowBits.value,
    checkpoint_name: elements.checkpoint.value,
    vae_name: elements.vae.value,
    text_encoder_name: elements.textEncoder.value,
    width: Number(elements.width.value),
    height: Number(elements.height.value),
    steps: Number(elements.steps.value),
    cfg_scale: Number(elements.cfgScale.value),
    shift: elements.shift ? readOptionalNumericValue(elements.shift) : null,
    flux_guidance: elements.fluxGuidance ? readOptionalNumericValue(elements.fluxGuidance) : null,
    edit_megapixels: elements.editMegapixels ? readOptionalNumericValue(elements.editMegapixels) : null,
    sampler_name: elements.sampler.value,
    scheduler_name: elements.scheduler.value,
    prompt_enhancement_enabled: elements.promptEnhancementEnabled?.checked ?? false,
    seed: Number(elements.seed.value),
    seed_extra: elements.seedExtra.checked,
    batch_size: Number(elements.batchSize.value),
    batch_count: Number(elements.batchCount.value),
    clip_skip: Number(elements.clipSkip.value),
    hires_enabled: elements.hiresEnabled.checked,
    hires_scale: Number(elements.hiresScale.value),
    hires_steps: Number(elements.hiresSteps.value),
    hires_denoise: Number(elements.hiresDenoise.value),
    hires_upscale_method: elements.hiresUpscaleMethod.value,
    template_lora_name: elements.templateLoraName?.value ?? "",
    lora_name: elements.loraName.value,
    lora_strength_model: Number(elements.loraStrengthModel.value),
    lora_strength_clip: Number(elements.loraStrengthClip.value),
    adetailer: parseJsonObjectField(elements.adetailer?.value ?? "{}"),
    controlnet_units: parseJsonObjectArrayField(elements.controlnetUnits?.value ?? "[]"),
  });
}

export const TXT2IMG_PAYLOAD_FIELD_MAP = Object.freeze({
  prompt: "prompt",
  negative_prompt: "negativePrompt",
  profile: "profileState",
  checkpoint_name: "checkpoint",
  vae_name: "vae",
  text_encoder_name: "textEncoder",
  dtype_profile: "lowBits",
  width: "width",
  height: "height",
  steps: "steps",
  cfg_scale: "cfgScale",
  shift: "shift",
  flux_guidance: "fluxGuidance",
  sampler_name: "sampler",
  scheduler_name: "scheduler",
  ideogram_mode: "ideogramMode",
  prompt_enhancement_enabled: "promptEnhancementEnabled",
  seed: "seed",
  seed_extra: "seedExtra",
  batch_count: "batchCount",
  batch_size: "batchSize",
  clip_skip: "clipSkip",
  hires_enabled: "hiresEnabled",
  hires_scale: "hiresScale",
  hires_steps: "hiresSteps",
  hires_denoise: "hiresDenoise",
  hires_upscale_method: "hiresUpscaleMethod",
  template_lora_name: "templateLoraName",
  template_lora_enabled: "templateLoraEnabled",
  template_lora_strength: "templateLoraStrength",
  template_lora_trigger_word: "templateLoraTriggerWord",
  lora_name: "loraName",
  lora_strength_model: "loraStrengthModel",
  lora_strength_clip: "loraStrengthClip",
});
