import {
  DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES,
  DEFAULT_NEWER_FAMILY_PROFILES,
  DEFAULT_PRIMARY_MODEL_CATEGORY_BY_FAMILY,
} from "../../web/rookieui_api.js";
import { registerRookieUIBootstrapExtension } from "../../web/rookieui_extension.js";
import { createMockComfyUIApp, createMockComfyUIRuntimeApi } from "./mocks/comfyui-app.js";

const params = new URLSearchParams(window.location.search);
const surface = params.get("surface") === "desktop" ? "desktop" : "standalone-web";
const sidebar = params.get("sidebar") !== "0";
const runtimeApiFetch = params.get("runtimeApiFetch") === "1";
const rejectRootApiFetch = params.get("rejectRootApiFetch") === "1";
const rejectRookieModels = params.get("rejectRookieModels") === "1";
const runtimeEventScenario = params.get("runtimeEventScenario") === "1";
const txt2imgLostResponse = params.get("txt2imgLostResponse") === "1";
const qwen21MissingNode = params.get("qwen21MissingNode") === "1";
// No shipped family states larger sizes yet; this stands in for one.
const roomySizes = params.get("roomySizes") === "1";
// The size PNG Info reads from a picture, as WIDTHxHEIGHT, where a test needs one a model cannot take.
const importSize = (params.get("importSize") ?? "").split("x").map(Number);
const qwen21EditImport = params.get("qwen21EditImport") || "";
const earlyTerminalScenario = params.get("earlyTerminalScenario") === "1";
const requestedImg2ImgDelayMs = Number(params.get("img2imgDelayMs") ?? 0);
const img2imgDelayMs = Number.isFinite(requestedImg2ImgDelayMs)
  ? Math.max(0, Math.min(5000, Math.trunc(requestedImg2ImgDelayMs)))
  : 0;

const apiURL = (route) => (typeof route === "string" && route.startsWith("/api") ? route : `/api${route}`);
const normalizeE2EApiRoute = (url) => (typeof url === "string" && url.startsWith("/api/") ? url.slice(4) : url);

const E2E_SELECTOR_DEFAULTS_BY_ID = Object.freeze({
  moss_image_base: { checkpoint_name: "moss_image_base_int8_convrot.safetensors", vae_name: "flux2-vae.safetensors", text_encoder_name: "qwen3.5_9b_int8_convrot.safetensors" },
  moss_image_sft: { checkpoint_name: "moss_image_sft_int8_convrot.safetensors", vae_name: "flux2-vae.safetensors", text_encoder_name: "qwen3.5_9b_int8_convrot.safetensors" },
  sd15: { checkpoint_name: "realvisxl.safetensors", vae_name: "Automatic", text_encoder_name: "Automatic" },
  sdxl: { checkpoint_name: "realvisxl.safetensors", vae_name: "Automatic", text_encoder_name: "Automatic" },
  pony: { checkpoint_name: "realvisxl.safetensors", vae_name: "Automatic", text_encoder_name: "Automatic" },
  illustrious: { checkpoint_name: "realvisxl.safetensors", vae_name: "Automatic", text_encoder_name: "Automatic" },
  noob: { checkpoint_name: "realvisxl.safetensors", vae_name: "Automatic", text_encoder_name: "Automatic" },
  flux: { checkpoint_name: "flux1-dev.safetensors", vae_name: "ae.safetensors", text_encoder_name: "Automatic" },
  flux2_dev: {
    checkpoint_name: "flux2_dev_fp8mixed.safetensors",
    vae_name: "full_encoder_small_decoder.safetensors",
    text_encoder_name: "mistral_3_small_flux2_bf16.safetensors",
    template_lora_name: "Flux/Flux_2-Turbo-LoRA_comfyui.safetensors",
  },
  krea2_turbo: {
    checkpoint_name: "krea2_turbo.safetensors",
    vae_name: "qwen_image_vae.safetensors",
    text_encoder_name: "Automatic",
    template_lora_name: "Krea/krea2_darkbrush.safetensors",
  },
  qwen_image: {
    checkpoint_name: "qwen_image_2512_fp8_e4m3fn.safetensors",
    vae_name: "qwen_image_vae.safetensors",
    text_encoder_name: "Automatic",
  },
  qwen_image_21: {
    checkpoint_name: "qwen_image_2.1_int8_convrot.safetensors",
    vae_name: "qwen_image_2.1_vae_bf16.safetensors",
    text_encoder_name: "qwen3vl_8b_int8_convrot.safetensors",
  },
  qwen_image_21_edit: {
    checkpoint_name: "qwen_image_2.1_int8_convrot.safetensors",
    vae_name: "qwen_image_2.1_vae_bf16.safetensors",
    text_encoder_name: "qwen3vl_8b_int8_convrot.safetensors",
  },
  qwen_image_edit: {
    checkpoint_name: "qwen_image_edit_fp8_e4m3fn.safetensors",
    vae_name: "qwen_image_vae.safetensors",
    text_encoder_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
  },
  firered_image_edit: {
    checkpoint_name: "FireRed-Image-Edit-1.1-transformer.safetensors",
    vae_name: "qwen_image_vae.safetensors",
    text_encoder_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
  },
  firered_image_edit_lightning: {
    checkpoint_name: "FireRed-Image-Edit-1.1-transformer.safetensors",
    vae_name: "qwen_image_vae.safetensors",
    text_encoder_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
  },
  flux_kontext_dev_edit: {
    checkpoint_name: "flux1-dev-kontext_fp8_scaled.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "clip_l.safetensors|t5xxl_fp8_e4m3fn_scaled.safetensors",
  },
  flux2_image_edit: {
    checkpoint_name: "flux2_dev_fp8mixed.safetensors",
    vae_name: "full_encoder_small_decoder.safetensors",
    text_encoder_name: "mistral_3_small_flux2_bf16.safetensors",
  },
  klein_9b_kv_image_edit: {
    checkpoint_name: "flux-2-klein-9b-kv-fp8.safetensors",
    vae_name: "flux2-vae.safetensors",
    text_encoder_name: "qwen_3_8b_fp8mixed.safetensors",
  },
  longcat_image_edit: {
    checkpoint_name: "longcat_image_edit_bf16.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "qwen_2.5_vl_7b_fp8_scaled.safetensors",
  },
  klein_4b: {
    checkpoint_name: "flux-2-klein-base-4b.safetensors",
    vae_name: "flux2-vae.safetensors",
    text_encoder_name: "Automatic",
  },
  klein_9b: {
    checkpoint_name: "flux-2-klein-base-9b-fp8.safetensors",
    vae_name: "full_encoder_small_decoder.safetensors",
    text_encoder_name: "Automatic",
  },
  anima: {
    checkpoint_name: "anima-preview3-base.safetensors",
    vae_name: "qwen_image_vae.safetensors",
    text_encoder_name: "Automatic",
  },
  chroma: { checkpoint_name: "Chroma1-HD-fp8mixed.safetensors", vae_name: "ae.safetensors", text_encoder_name: "Automatic" },
  ernie_image: {
    checkpoint_name: "ernie-image.safetensors",
    vae_name: "flux2-vae.safetensors",
    text_encoder_name: "Automatic",
  },
  ernie_image_turbo: {
    checkpoint_name: "ernie-image-turbo.safetensors",
    vae_name: "flux2-vae.safetensors",
    text_encoder_name: "Automatic",
  },
  hidream_i1_dev_fp8: {
    checkpoint_name: "hidream_i1_dev_fp8.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "Automatic",
  },
  hidream_i1_fast: {
    checkpoint_name: "hidream_i1_fast_fp8.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "Automatic",
  },
  hidream_i1_full: {
    checkpoint_name: "hidream_i1_full_fp8.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "Automatic",
  },
  longcat_image: {
    checkpoint_name: "longcat_image_bf16.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "Automatic",
  },
  z_image: { checkpoint_name: "z_image_bf16.safetensors", vae_name: "ae.safetensors", text_encoder_name: "Automatic" },
  z_image_turbo: {
    checkpoint_name: "z_image_turbo_bf16.safetensors",
    vae_name: "ae.safetensors",
    text_encoder_name: "Automatic",
  },
});

const E2E_MODEL_FAMILY_ENTRIES = DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES.map((entry) => ({
  ...entry,
  notes: [],
  checkpoint_name: E2E_SELECTOR_DEFAULTS_BY_ID[entry.id]?.checkpoint_name ?? "__host_default__",
  vae_name: E2E_SELECTOR_DEFAULTS_BY_ID[entry.id]?.vae_name ?? "Automatic",
  text_encoder_name: E2E_SELECTOR_DEFAULTS_BY_ID[entry.id]?.text_encoder_name ?? "Automatic",
  template_lora_name: E2E_SELECTOR_DEFAULTS_BY_ID[entry.id]?.template_lora_name ?? "",
  ...(roomySizes && entry.id === "sdxl" ? { max_dimension: 4096, dimension_step: 32 } : {}),
}));

const E2E_PARITY_PROFILES = E2E_MODEL_FAMILY_ENTRIES.map((entry) => ({
  id: entry.id,
  title: entry.title,
  base_family: entry.translation_base_family,
  prompt_encoder: entry.prompt_encoder,
  default_width: entry.default_width,
  default_height: entry.default_height,
  default_steps: entry.default_steps,
  default_cfg_scale: entry.default_cfg_scale,
  default_sampler: entry.default_sampler,
  default_scheduler: entry.default_scheduler,
  default_clip_skip: entry.default_clip_skip,
  supports_clip_skip: entry.supports_clip_skip,
  text_encoder_visible: entry.text_encoder_visible,
  shift_visible: entry.shift_visible,
  default_shift: entry.default_shift,
  flux_guidance_visible: entry.flux_guidance_visible,
  default_flux_guidance: entry.default_flux_guidance,
  prompt_enhancement_visible: entry.prompt_enhancement_visible,
  default_prompt_enhancement_enabled: entry.default_prompt_enhancement_enabled,
  edit_megapixels_visible: entry.edit_megapixels_visible,
  default_edit_megapixels: entry.default_edit_megapixels,
  available_surface_flows: entry.available_surface_flows,
  notes: [...entry.notes],
}));

const E2E_PRESETS = E2E_MODEL_FAMILY_ENTRIES.map((entry) => ({
  id: entry.id,
  title: entry.id === "sd15" ? "SD1.5" : entry.id === "sdxl" ? "SDXL" : entry.title,
  profile: entry.id,
  base_family: entry.public_base_family,
  checkpoint_name: entry.checkpoint_name,
  vae_name: entry.vae_name,
  text_encoder_name: entry.text_encoder_name,
  template_lora_name: entry.template_lora_name,
  template_lora_enabled: entry.default_template_lora_enabled,
  template_lora_strength: entry.default_template_lora_strength,
  template_lora_trigger_word: entry.default_template_lora_trigger_word,
  width: entry.default_width,
  height: entry.default_height,
  steps: entry.default_steps,
  cfg_scale: entry.default_cfg_scale,
  shift: entry.default_shift ?? null,
  flux_guidance: entry.default_flux_guidance ?? null,
  edit_megapixels: entry.default_edit_megapixels ?? null,
  sampler_name: entry.default_sampler,
  scheduler_name: entry.scheduler_control_mode === "generic" ? entry.default_scheduler : "",
  scheduler_control_mode: entry.scheduler_control_mode,
  negative_prompt_mode: entry.negative_prompt_mode,
  clip_skip: entry.default_clip_skip,
  prompt_enhancement_enabled: entry.default_prompt_enhancement_enabled ?? false,
}));

const E2E_NEWER_FAMILY_PROFILES = DEFAULT_NEWER_FAMILY_PROFILES.map((entry) => ({ ...entry, aliases: [...entry.aliases] }));
const E2E_PRIMARY_MODEL_CATEGORY_BY_FAMILY = { ...DEFAULT_PRIMARY_MODEL_CATEGORY_BY_FAMILY };

// IMPORTANT: keep this fixture order stable; bootstrap.spec.js pins the diffusion-model selector contract.
const E2E_DIFFUSION_PROFILE_ORDER = Object.freeze([
  "moss_image_base",
  "moss_image_sft",
  "flux",
  "flux_kontext_dev_edit",
  "flux2_dev",
  "flux2_image_edit",
  "qwen_image",
  "qwen_image_21",
  "qwen_image_21_edit",
  "qwen_image_edit",
  "firered_image_edit",
  "klein_4b",
  "klein_9b",
  "klein_9b_kv_image_edit",
  "anima",
  "chroma",
  "ernie_image",
  "ernie_image_turbo",
  "hidream_i1_dev_fp8",
  "hidream_i1_fast",
  "hidream_i1_full",
  "krea2_turbo",
  "longcat_image",
  "longcat_image_edit",
  "z_image",
  "z_image_turbo",
]);

const E2E_MODEL_FAMILY_ENTRY_BY_ID = Object.freeze(
  Object.fromEntries(E2E_MODEL_FAMILY_ENTRIES.map((entry) => [entry.id, entry])),
);

const E2E_DIFFUSION_MODELS = [...new Set(E2E_DIFFUSION_PROFILE_ORDER.map(
  (profileId) => E2E_MODEL_FAMILY_ENTRY_BY_ID[profileId]?.checkpoint_name,
).filter(Boolean))];

const E2E_VAE_OPTIONS = [
  "Automatic",
  "ae.safetensors",
  "flux2-vae.safetensors",
  "full_encoder_small_decoder.safetensors",
  "qwen_image_vae.safetensors",
  "qwen_image_2.1_vae_bf16.safetensors",
];

const E2E_TEXT_ENCODER_OPTIONS = [
  "qwen3.5_9b_int8_convrot.safetensors",
  "Automatic",
  "clip_l.safetensors",
  "clip_l_hidream.safetensors",
  "clip_g_hidream.safetensors",
  "ernie-image-prompt-enhancer.safetensors",
  "llama_3.1_8b_instruct_fp8_scaled.safetensors",
  "mistral_3_small_flux2_bf16.safetensors",
  "ministral-3-3b.safetensors",
  "qwen_2.5_vl_7b_fp8_scaled.safetensors",
  "qwen_3_06b_base.safetensors",
  "qwen_3_4b.safetensors",
  "qwen_3_8b_fp8mixed.safetensors",
  "qwen3vl_8b_int8_convrot.safetensors",
  "t5xxl_fp16.safetensors",
  "t5xxl_fp8_e4m3fn_scaled.safetensors",
];

// DEBUG HOTSPOT: keep this host fixture broad enough to catch compatibility-dropdown regressions.
const E2E_DTYPE_PROFILES = [
  {
    id: "automatic",
    title: "Automatic",
    summary: "Use the host default diffusion weight dtype policy.",
    default: true,
    experimental: false,
    aliases: [],
  },
  {
    id: "automatic_fp16_lora",
    title: "Automatic (fp16 LoRA)",
    summary: "Keep the host default dtype while preferring fp16 LoRA execution.",
    default: false,
    experimental: false,
    aliases: [],
  },
  {
    id: "nf4",
    title: "NF4",
    summary: "Optional low-bit diffusion storage hint.",
    default: false,
    experimental: true,
    aliases: [],
  },
  {
    id: "fp4",
    title: "FP4",
    summary: "Optional fp4 diffusion storage hint.",
    default: false,
    experimental: true,
    aliases: [],
  },
  {
    id: "float8_e4m3fn",
    title: "Float8 E4M3FN",
    summary: "Optional float8-e4m3fn storage hint.",
    default: false,
    experimental: true,
    aliases: ["float8-e4m3fn"],
  },
  {
    id: "float8_e5m2",
    title: "Float8 E5M2",
    summary: "Optional float8-e5m2 storage hint.",
    default: false,
    experimental: true,
    aliases: ["float8-e5m2"],
  },
];

if (surface === "desktop") {
  window.__COMFYUI_DESKTOP__ = true;
  window.electronAPI = {};
}

window.__ROOKIEUI_E2E_REQUESTS__ = {
  txt2img: [],
  img2img: [],
  extras: [],
  fetchApiRoutes: [],
  fetchApiNetworkPaths: [],
  rootFetchPaths: [],
  xyzPlot: {
    estimate: [],
    run: [],
    cancel: [],
  },
};

window.__ROOKIEUI_E2E_XYZ__ = {
  sessions: {},
};

async function handleE2EFetch(url, options = {}) {
  const route = normalizeE2EApiRoute(url);
  const routeUrl = new URL(String(route), window.location.origin);
  if (routeUrl.pathname.endsWith("/view")) {
    const rgbaPng = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNkZGJmYGZmbgAAANUAkaVBWMMAAAAASUVORK5CYII="),
      (character) => character.charCodeAt(0),
    );
    return new Response(new Blob([rgbaPng], { type: "image/png" }), {
      status: 200,
      headers: { "Content-Type": "image/png" },
    });
  }
  if (route === "/rookieui/generate/txt2img") {
    const payload = JSON.parse(options.body ?? "{}");
    window.__ROOKIEUI_E2E_REQUESTS__.txt2img.push(payload);
    if (qwen21MissingNode && payload.profile === "qwen_image_21") {
      return new Response(JSON.stringify({
        service: "rookieui",
        status: "invalid-request",
        detail: "Qwen Image 2.1 requires host node TextEncodeQwenImage21.",
      }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    if (txt2imgLostResponse) {
      throw new TypeError("synthetic response lost after acceptance");
    }
    if (earlyTerminalScenario) {
      e2eRuntimeApi.dispatch("execution_error", { prompt_id: "foreign-prompt" });
      e2eRuntimeApi.dispatch("execution_success", { prompt_id: "e2e-prompt-123" });
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    return new Response(
      JSON.stringify({
        mode: "queued",
        workflow_kind: payload.hires_enabled ? "txt2img-sd15-hires" : "txt2img-sd15",
        submission: {
          accepted: true,
          prompt_id: "e2e-prompt-123",
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/generate/img2img") {
    const payload = JSON.parse(options.body ?? "{}");
    window.__ROOKIEUI_E2E_REQUESTS__.img2img.push(payload);
    if (img2imgDelayMs > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, img2imgDelayMs));
    }
    return new Response(
      JSON.stringify({
        mode: "queued",
        workflow_kind: payload.hires_enabled ? "inpaint-sd15-hires" : "inpaint-sd15",
        submission: {
          accepted: true,
          prompt_id: "e2e-img2img-456",
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/pnginfo/inspect") {
    // The metadata the PngInfo board draws, for the measured comparison with it.
    if (params.get("pnginfoBoard") === "1") {
      const prompt = "A red ceramic mug on a white studio table, clean product photograph.";
      return new Response(
        JSON.stringify({
          source_type: "a1111",
          target_form: "txt2img",
          payload: {
            prompt,
            steps: 28,
            sampler_name: "DPM++ 2M",
            scheduler_name: "Karras",
            cfg_scale: 7,
            seed: 46,
            checkpoint_name: "legacy/amanatsuIllustrious_v11.safetensors",
          },
          raw_parameters: { "Size-1": 1024, "Size-2": 1024, "Model hash": "[MODEL HASH]" },
          metadata_items: { parameters: prompt },
          apply_targets: ["txt2img", "img2img"],
          unsupported_fields: ["Token merging ratio"],
          warnings: [
            "Imported checkpoint was not found in the current host inventory and fell back to the active default.",
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (params.get("mossPng") === "1") {
      return new Response(JSON.stringify({ source_type: "rookieui", target_form: "txt2img",
        payload: { profile: "moss_image_sft", prompt: "synthetic PNG restored 中文", negative_prompt: "synthetic negative",
          checkpoint_name: "moss_image_sft_int8_convrot.safetensors", text_encoder_name: "qwen3.5_9b_int8_convrot.safetensors",
          vae_name: "flux2-vae.safetensors", width: 768, height: 1024, steps: 27, cfg_scale: 3,
          sampler_name: "er_sde", scheduler_name: "simple", seed: 321, batch_size: 1, batch_count: 1,
          moss_options: { slg_enabled: true, ...(params.get("mossLayout") === "1" ? { layout: {
            enabled: true, elements: [{ kind: "text", caption: "synthetic PNG layout", text: "還原\ntext",
              bbox: [100, 200, 800, 900], palette: ["#abcdef"] }],
          } } : {}) } },
        apply_targets: ["txt2img"], warnings: ["MOSS Image img2img transfer is unavailable."], unsupported_fields: [],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(
      JSON.stringify({
        service: "rookieui",
        status: "ok",
        source_type: "a1111",
        target_form: qwen21EditImport ? "img2img" : "txt2img",
        payload: qwen21EditImport ? {
          profile: "qwen_image_21_edit",
          prompt: "synthetic restore edit",
          image_asset: "synthetic-restore-1",
          reference_images: [
            { image_asset: "synthetic-restore-1" },
            { image_asset: "synthetic-restore-2" },
          ],
          main_reference_index: qwen21EditImport === "nonzero" ? 1 : 0,
          reference_resolution: 1024,
          output_size_mode: "custom",
          edit_task: "background_removal",
          width: 768,
          height: 1024,
        } : {
          prompt: "e2e imported prompt",
          negative_prompt: "e2e imported negative",
          steps: 31,
          cfg_scale: 6.5,
          seed: 987654,
          width: importSize[0] || 768,
          height: importSize[1] || 768,
          sampler_name: "euler_ancestral",
          scheduler_name: "normal",
          checkpoint_name: "realvisxl.safetensors",
          vae_name: "Automatic",
          clip_skip: 2,
          image_asset: "pnginfo_asset.png",
        },
        metadata_items: {
          parameters: "e2e imported prompt",
          Prompt: "e2e imported prompt",
          "Negative prompt": "e2e imported negative",
        },
        apply_targets: ["txt2img", "img2img"],
        asset_handle: "pnginfo_asset.png",
        unsupported_fields: ["ENSD"],
        warnings: [],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/extras/run") {
    const payload = JSON.parse(options.body ?? "{}");
    window.__ROOKIEUI_E2E_REQUESTS__.extras.push(payload);
    // The run the Extras board draws, for the measured comparison with it.
    if (params.get("extrasBoard") === "1") {
      const canvas = Object.assign(document.createElement("canvas"), { width: 2048, height: 2048 });
      canvas.getContext("2d").fillRect(0, 0, 2048, 2048);
      return new Response(
        JSON.stringify({
          status: "ok",
          mode: "single_image",
          output_assets: ["rookieui_extras_output.png"],
          preview_asset: "rookieui_extras_output.png",
          preview_data_url: canvas.toDataURL("image/png"),
          warnings: [],
          diagnostics: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        status: "ok",
        mode: payload.mode ?? "single_image",
        output_assets: ["rookieui_extras_output.png"],
        preview_asset: "rookieui_extras_output.png",
        preview_data_url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=", // pragma: allowlist secret
        warnings: ["Selected upscaler 'model-a.pth' is unavailable; used PIL Lanczos fallback."],
        diagnostics: [{ face_restoration: "gfpgan", restored_faces: 0, status: "unavailable" }],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/controlnet/control_types") {
    // The depth preprocessors take no thresholds (_NO_THRESHOLD_BASES in rookieui/services/controlnet_profiles.py).
    // IMPORTANT: answer the profiles only. A control_types entry replaces the module list the sidebar holds, and an
    // "All" entry with a short list leaves the pickers without their modules.
    const depth = ["depth", "depth_anything_v2", "depth_anything", "depth_midas", "depth_zoe", "depth_leres"];
    const profiles = Object.fromEntries(
      depth.map((key) => [key, { option_key: key, ui_fields: ["processor_res", "pixel_perfect"] }]),
    );
    return new Response(JSON.stringify({ preprocessor_profiles: profiles }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (route === "/rookieui/controlnet/detect") {
    return new Response(
      JSON.stringify({
        service: "rookieui",
        status: "ok",
        images: ["data:image/png;base64,cHJlcHJvY2Vzc29yLXByZXZpZXc="],
        detect_backend: "comfy_host_preprocessor",
        processor: "DepthAnythingV2",
        requested_module: "depth",
        warning_codes: [],
        warnings: [],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/xyz-plot/axes") {
    return new Response(
      JSON.stringify({
        contract: {
          version: "r125-20260417",
          surface: "xyz_plot_axes",
          route_family: "/rookieui/xyz-plot",
        },
        axes: {
          steps: {
            axis_id: "steps",
            title: "Steps",
            support_tier: "direct",
            mode_scopes: ["txt2img", "img2img"],
            value_input_mode: "int_csv_or_range",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "Steps",
            notes: [],
          },
          cfg_scale: {
            axis_id: "cfg_scale",
            title: "CFG Scale",
            support_tier: "direct",
            mode_scopes: ["txt2img", "img2img"],
            value_input_mode: "float_csv_or_range",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "CFG Scale",
            notes: [],
          },
          seed: {
            axis_id: "seed",
            title: "Seed",
            support_tier: "direct",
            mode_scopes: ["txt2img", "img2img"],
            value_input_mode: "int_csv_or_range",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "Seed",
            notes: [],
          },
          checkpoint_name: {
            axis_id: "checkpoint_name",
            title: "Checkpoint Name",
            support_tier: "direct",
            mode_scopes: ["txt2img", "img2img"],
            value_input_mode: "choices_or_csv",
            choices: ["realvisxl.safetensors", "flux1-dev.safetensors"],
            session_runner_support: true,
            a1111_reference_label: "Checkpoint name",
            notes: [],
          },
          prompt_sr: {
            axis_id: "prompt_sr",
            title: "Prompt S/R",
            support_tier: "adapted",
            mode_scopes: ["txt2img", "img2img"],
            value_input_mode: "prompt_sr_csv",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "Prompt S/R",
            notes: [],
          },
          prompt_order: {
            axis_id: "prompt_order",
            title: "Prompt order",
            support_tier: "adapted",
            mode_scopes: ["txt2img", "img2img"],
            value_input_mode: "permutation_csv",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "Prompt order",
            notes: [],
          },
          hires_steps: {
            axis_id: "hires_steps",
            title: "Hires Steps",
            support_tier: "adapted",
            mode_scopes: ["txt2img"],
            value_input_mode: "int_csv_or_range",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "Hires steps",
            notes: [],
          },
          hires_upscaler: {
            axis_id: "hires_upscaler",
            title: "Hires Upscaler",
            support_tier: "adapted",
            mode_scopes: ["txt2img"],
            value_input_mode: "choices_or_csv",
            choices: ["Latent", "Latent (bicubic)", "Latent (nearest-exact)", "Area", "Bislerp"],
            session_runner_support: true,
            a1111_reference_label: "Hires upscaler",
            notes: [],
          },
          denoising_strength: {
            axis_id: "denoising_strength",
            title: "Denoising",
            support_tier: "direct",
            mode_scopes: ["img2img"],
            value_input_mode: "float_csv_or_range",
            choices: [],
            session_runner_support: true,
            a1111_reference_label: "Denoising",
            notes: [],
          },
        },
        axis_order: [
          "steps",
          "cfg_scale",
          "seed",
          "checkpoint_name",
          "prompt_sr",
          "prompt_order",
          "hires_steps",
          "hires_upscaler",
          "denoising_strength",
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  // The estimate and the running session the Xyz board draws, for the measured comparison with it.
  if (params.get("xyzBoard") === "1" && /^\/rookieui\/xyz-plot\/(estimate|run|sessions\/)/.test(route)) {
    const canvas = Object.assign(document.createElement("canvas"), { width: 800, height: 800 });
    canvas.getContext("2d").fillRect(0, 0, 800, 800);
    const session = {
      session_id: "xyz-board",
      status: "in_progress",
      summary: { total_cells: 9, completed_cells: 4, queued_cells: 5, failed_cells: 0 },
      cells: [],
      results: {
        status: "running",
        main_grid: { preview_data_url: canvas.toDataURL("image/png") },
        sub_grids: [],
        lone_images: [],
        warnings: [],
      },
    };
    const estimate = {
      cell_count: 9,
      generated_image_count: 9,
      total_step_estimate: 252,
      projected_grid_megapixels: 9.44,
    };
    const body = route.endsWith("/estimate")
      ? { estimate, can_run: true, warnings: [], warning_codes: [] }
      : { session };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  if (route === "/rookieui/xyz-plot/estimate") {
    const payload = JSON.parse(options.body ?? "{}");
    window.__ROOKIEUI_E2E_REQUESTS__.xyzPlot.estimate.push(payload);
    const axisCount = Array.isArray(payload.axes) ? payload.axes.length : 0;
    return new Response(
      JSON.stringify({
        estimate: {
          cell_count: axisCount * 3,
          generated_image_count: axisCount * 3,
          total_step_estimate: 96,
          projected_grid_megapixels: 2.4,
        },
        can_run: axisCount > 0,
        warnings: [],
        warning_codes: [],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/xyz-plot/run") {
    const payload = JSON.parse(options.body ?? "{}");
    window.__ROOKIEUI_E2E_REQUESTS__.xyzPlot.run.push(payload);
    const sessionId = `xyz-e2e-${window.__ROOKIEUI_E2E_REQUESTS__.xyzPlot.run.length}`;
    window.__ROOKIEUI_E2E_XYZ__.sessions[sessionId] = {
      session_id: sessionId,
      status: "in_progress",
      seed_policy: {
        keep_negative_one_seed: Boolean(payload.keep_negative_one_seed),
        vary_seeds_x: Boolean(payload.vary_seeds_x),
        vary_seeds_y: Boolean(payload.vary_seeds_y),
        vary_seeds_z: Boolean(payload.vary_seeds_z),
        fixed_base_seed: payload.keep_negative_one_seed ? null : 101,
        fixed_axis_values: {},
      },
      summary: {
        total_cells: 9,
        completed_cells: 3,
        queued_cells: 2,
        failed_cells: 0,
      },
      axes: payload.axes ?? [],
      cells: [{ resolved_seed: 101 }, {}, {}, {}],
      results: {
        status: "running",
        main_grid: {},
        sub_grids: [],
        lone_images: [],
        warnings: [],
      },
    };
    return new Response(
      JSON.stringify({
        session: window.__ROOKIEUI_E2E_XYZ__.sessions[sessionId],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/rookieui/xyz-plot/sessions/") && route.endsWith("/cancel")) {
    const sessionId = route.split("/").at(-2);
    const payload = JSON.parse(options.body ?? "{}");
    window.__ROOKIEUI_E2E_REQUESTS__.xyzPlot.cancel.push({ sessionId, payload });
    const session = window.__ROOKIEUI_E2E_XYZ__.sessions[sessionId] ?? {
      session_id: sessionId,
      seed_policy: {
        keep_negative_one_seed: false,
        vary_seeds_x: false,
        vary_seeds_y: false,
        vary_seeds_z: false,
        fixed_base_seed: 101,
        fixed_axis_values: {},
      },
      summary: { total_cells: 0, completed_cells: 0, queued_cells: 0, failed_cells: 0 },
      axes: [],
      cells: [],
      results: { status: "pending", main_grid: {}, sub_grids: [], lone_images: [], warnings: [] },
    };
    session.status = "cancelled";
    session.cancel_requested = true;
    window.__ROOKIEUI_E2E_XYZ__.sessions[sessionId] = session;
    return new Response(
      JSON.stringify({ session }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/rookieui/xyz-plot/sessions/")) {
    const sessionId = route.split("?")[0].split("/").pop();
    const session = window.__ROOKIEUI_E2E_XYZ__.sessions[sessionId] ?? {
      session_id: sessionId,
      status: "completed",
      seed_policy: {
        keep_negative_one_seed: false,
        vary_seeds_x: false,
        vary_seeds_y: false,
        vary_seeds_z: false,
        fixed_base_seed: 101,
        fixed_axis_values: {},
      },
      summary: {
        total_cells: 9,
        completed_cells: 9,
        queued_cells: 0,
        failed_cells: 0,
      },
      axes: [],
      cells: [{ resolved_seed: 101 }, { resolved_seed: 101 }],
      results: {
        status: "ready",
        main_grid: { preview_data_url: "data:image/png;base64,ZmFrZQ==" },
        sub_grids: [{ z_index: 0 }],
        lone_images: [{ cell_id: "cell-1" }],
        warnings: [],
      },
    };
    if (session.status === "in_progress") {
      session.status = "completed";
      session.summary = {
        total_cells: 9,
        completed_cells: 9,
        queued_cells: 0,
        failed_cells: 0,
      };
      session.cells = [{ resolved_seed: 101 }, { resolved_seed: 101 }];
      session.results = {
        status: "ready",
        main_grid: { preview_data_url: "data:image/png;base64,ZmFrZQ==" },
        sub_grids: [{ z_index: 0 }],
        lone_images: [{ cell_id: "cell-1" }, { cell_id: "cell-2" }],
        warnings: [],
      };
      window.__ROOKIEUI_E2E_XYZ__.sessions[sessionId] = session;
    }
    return new Response(
      JSON.stringify({ session }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/rookieui/xyz-plot/sessions")) {
    return new Response(
      JSON.stringify({
        sessions: Object.values(window.__ROOKIEUI_E2E_XYZ__.sessions),
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/models") {
    if (rejectRookieModels) {
      return new Response(JSON.stringify({ status: "not-found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({
        source: "host",
        checkpoints: ["realvisxl.safetensors"],
        clip: [],
        clip_vision: [],
        controlnet: [],
        diffusion_models: E2E_DIFFUSION_MODELS,
        vae: E2E_VAE_OPTIONS,
        text_encoders: E2E_TEXT_ENCODER_OPTIONS,
        embeddings: ["badhandv4.pt"],
        loras: [
          "detail_tweaker.safetensors",
          "Flux/Flux_2-Turbo-LoRA_comfyui.safetensors",
          "Krea/krea2_darkbrush.safetensors",
          "Qwen-Image-Edit-Lightning-4steps-V1.0-bf16.safetensors",
          "FireRed-Image-Edit-1.0-Lightning-8steps-v1.0.safetensors",
        ],
        ultralytics: ["sam2_b.pt"],
        unet: [],
        upscale_models: ["4x-UltraSharp.pth"],
        default_checkpoint: "realvisxl.safetensors",
        default_vae: "Automatic",
        default_text_encoder: "Automatic",
        catalog: {
          surface_groups: [
            {
              id: "sd_generation",
              title: "SD Generation",
              categories: ["checkpoints", "diffusion_models", "vae", "text_encoders", "embeddings", "loras"],
            },
          ],
          primary_model_category_by_family: E2E_PRIMARY_MODEL_CATEGORY_BY_FAMILY,
          categories: {
            checkpoints: {
              title: "Checkpoints",
              items: ["realvisxl.safetensors"],
              default_value: "realvisxl.safetensors",
              sidebar_visible: true,
            },
            diffusion_models: {
              title: "Diffusion Models",
              items: E2E_DIFFUSION_MODELS,
              default_value: E2E_DIFFUSION_MODELS[0],
              sidebar_visible: false,
            },
          },
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/object_info") {
    return new Response(
      JSON.stringify({
        CheckpointLoaderSimple: {
          input: {
            required: {
              ckpt_name: [["realvisxl.safetensors"], {}],
            },
          },
        },
        VAELoader: {
          input: {
            required: {
              vae_name: [E2E_VAE_OPTIONS, {}],
            },
          },
        },
        UNETLoader: {
          input: {
            required: {
              unet_name: [E2E_DIFFUSION_MODELS, {}],
            },
          },
        },
        DualCLIPLoader: {
          input: {
            required: {
              clip_name1: [E2E_TEXT_ENCODER_OPTIONS, {}],
              clip_name2: [E2E_TEXT_ENCODER_OPTIONS, {}],
            },
          },
        },
        LoraLoader: {
          input: {
            required: {
              lora_name: [
                [
                  "detail_tweaker.safetensors",
                  "Qwen-Image-Edit-Lightning-4steps-V1.0-bf16.safetensors",
                  "FireRed-Image-Edit-1.0-Lightning-8steps-v1.0.safetensors",
                ],
                {},
              ],
            },
          },
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/compatibility") {
    return new Response(
      JSON.stringify({
        source: "internal",
        samplers: [
          { id: "er_sde", title: "ER SDE", tier: "core", default: false, aliases: [] },
          { id: "euler_ancestral", title: "Euler a", tier: "core", default: true, aliases: ["euler a"] },
          { id: "dpmpp_2m", title: "DPM++ 2M", tier: "core", default: false, aliases: ["dpm++ 2m"] },
        ],
        schedulers: [
          { id: "simple", title: "Simple", tier: "core", default: false, aliases: [] },
          { id: "normal", title: "Normal", tier: "core", default: true, aliases: ["automatic"] },
          { id: "ddim_uniform", title: "DDIM Uniform", tier: "extended", default: false, aliases: ["ddim"] },
        ],
        runtime_profiles: [
          {
            id: "balanced",
            title: "Balanced",
            summary: "Default RookieUI runtime policy with no extra host-memory hints.",
            default: true,
            experimental: false,
            aliases: [],
          },
        ],
        dtype_profiles: E2E_DTYPE_PROFILES,
        newer_family_profiles: E2E_NEWER_FAMILY_PROFILES,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/rookieui/queue/")) {
    const promptId = route.split("?")[0].split("/").pop();
    return new Response(
      JSON.stringify({
        source: "host",
        queue_remaining: 0,
        job: earlyTerminalScenario ? null : {
          id: promptId,
          status: runtimeEventScenario ? "in_progress" : "completed",
          output_filenames: runtimeEventScenario ? [] : ["history-image.png"],
          reusable_outputs: runtimeEventScenario ? [] : ["history-image.png"],
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/history/")) {
    const promptId = route.split("/").pop();
    if (earlyTerminalScenario) {
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    return new Response(
      JSON.stringify(
        runtimeEventScenario
          ? {}
          : {
              [promptId]: {
                outputs: {
                  "7": {
                    images: [{ filename: "history-image.png", subfolder: "", type: "output" }],
                  },
                },
              },
            },
      ),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/rookieui/queue")) {
    // A queue that changed after the page loaded; a test sets it.
    if (window.__rookieuiQueue) {
      return new Response(JSON.stringify(window.__rookieuiQueue), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    // The five jobs the Queue board draws, for the measured comparison with it.
    if (params.get("queueBoard") === "1") {
      const jobs = [
        ["5f2f0c1e-7a44-4b0e-9d0b-1c6b8a2f9e10", "in_progress"],
        ["9ad1c7b2-0e53-4f6f-8b1d-73f0e2c4a581", "pending"],
        ["b0c23f91-db1b-44b4-99e6-b62e7c3c0e53", "completed"],
        ["27e6d0a8-3c9f-4a12-b5c7-e81f4d6b9032", "completed"],
        ["c41b8e75-62d0-47fa-a9e3-05d7f1b2c86a", "failed"],
      ].map(([id, status]) => ({
        id,
        status,
        reusable_outputs: status === "completed" ? ["history-image.png"] : [],
      }));
      return new Response(JSON.stringify({ source: "host", queue_remaining: 2, jobs }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({
        source: "host",
        queue_remaining: 1,
        jobs: [
          {
            id: "prompt-history",
            status: "completed",
            output_filenames: ["history-image.png"],
            reusable_outputs: ["history-image.png"],
          },
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/presets") {
    return new Response(
      JSON.stringify({
        source: "host",
        presets: E2E_PRESETS,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route === "/rookieui/prompt-tools/config") {
    const method = String(options.method ?? "GET").toUpperCase();
    if (method !== "GET") {
      const payload = JSON.parse(options.body ?? "{}");
      return new Response(
        JSON.stringify({
          ok: true,
          config: payload,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }
    return new Response(
      JSON.stringify({
        config: {
          language: "en",
          theme_style: "rookieui_classic",
          history_limit: 100,
          favorites_limit: 100,
          formatting_rules: {
            dedupe_commas: true,
            normalize_spacing: true,
            trim_outer_whitespace: true,
          },
          ui_preferences: {
            default_open: false,
            preferred_panel: "editor",
            show_history: true,
            show_favorites: true,
          },
          translation: { default_provider: "", providers: {} },
          ai_assist: {
            default_provider: "",
            providers: {},
            instruction_preset: "Write a concise Stable Diffusion prompt.",
          },
        },
        blacklist: { enabled: false, entries: [], translation_entries: [] },
        host_actions: {
          danbooru_upsample: {
            action_id: "danbooru_upsample",
            title: "Upsample Tags",
            route_path: "/rookieui/prompt-tools/upsample",
            available: false,
            availability: {
              status: "host_missing",
              detail: "Host-installed Danbooru upsampler node is not available in the active ComfyUI registry.",
            },
          },
        },
        language_options: [
          { code: "en", title: "English", native_title: "English", aliases: ["en_US"], fallback_code: "en" },
          { code: "zh-TW", title: "Traditional Chinese", native_title: "繁體中文", aliases: ["zh_TW"], fallback_code: "en" },
          { code: "zh-CN", title: "Simplified Chinese", native_title: "简体中文", aliases: ["zh_CN"], fallback_code: "en" },
          { code: "zh-HK", title: "Traditional Chinese (Hong Kong)", native_title: "繁體中文 (香港)", aliases: ["zh_HK"], fallback_code: "zh-TW" },
          { code: "ja", title: "Japanese", native_title: "日本語", aliases: ["ja_JP"], fallback_code: "en" },
          { code: "ko", title: "Korean", native_title: "한국어", aliases: ["ko_KR"], fallback_code: "en" },
        ],
        theme_style_options: [
          { id: "rookieui_classic", title: "RookieUI Classic" },
          { id: "rookieui_graphite", title: "Graphite Studio" },
          { id: "rookieui_tagboard", title: "Tag Board" },
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  if (route.startsWith("/rookieui/prompt-tools/catalog")) {
    const routeUrl = new URL(route, "http://rookieui.test");
    const language = routeUrl.searchParams.get("language") === "zh-TW" ? "zh-TW" : "en";
    return new Response(
      JSON.stringify({
        contract: { surface: "prompt_tools_catalog" },
        group_tags: {
          language,
          source: "e2e",
          groups: [
            {
              id: "facial_expression",
              title: language === "zh-TW" ? "表情動作" : "Facial expression",
              tags: ["looking at viewer", "smile"],
              tag_entries: [
                {
                  tag: "looking at viewer",
                  label: language === "zh-TW" ? "看向鏡頭" : "looking at viewer",
                  local_label: language === "zh-TW" ? "看向鏡頭" : "",
                  english_label: "looking at viewer",
                  insert_token: "looking at viewer",
                  highlight: "composition",
                },
                {
                  tag: "smile",
                  label: language === "zh-TW" ? "微笑" : "smile",
                  local_label: language === "zh-TW" ? "微笑" : "",
                  english_label: "smile",
                  insert_token: "smile",
                  highlight: "style",
                },
              ],
              subgroups: [
                {
                  id: "eyes",
                  title: language === "zh-TW" ? "眼睛" : "Eyes",
                  tag_entries: [
                    {
                      tag: "looking at viewer",
                      label: language === "zh-TW" ? "看向鏡頭" : "looking at viewer",
                      local_label: language === "zh-TW" ? "看向鏡頭" : "",
                      english_label: "looking at viewer",
                      insert_token: "looking at viewer",
                      highlight: "composition",
                    },
                  ],
                },
                {
                  id: "mouth",
                  title: language === "zh-TW" ? "嘴部" : "Mouth",
                  tag_entries: [
                    {
                      tag: "smile",
                      label: language === "zh-TW" ? "微笑" : "smile",
                      local_label: language === "zh-TW" ? "微笑" : "",
                      english_label: "smile",
                      insert_token: "smile",
                      highlight: "style",
                    },
                  ],
                },
              ],
            },
          ],
        },
        tagcomplete: { language, source: "e2e", entries: [] },
        prompt_library: { source: "e2e", sections: [] },
        extra_networks: { embeddings: [], loras: [] },
        catalog_highlights: {
          token_families: {
            plain: { highlight: "plain" },
            weighted: { highlight: "quality" },
            schedule: { highlight: "composition" },
            embedding: { highlight: "embedding" },
            lora: { highlight: "lora" },
            lycoris: { highlight: "lora" },
            break: { highlight: "composition" },
            and: { highlight: "composition" },
          },
          catalog_categories: {},
        },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  return new Response(
    JSON.stringify({
      service: "rookieui",
      visibility: "internal",
      shell_version: "0.1.0",
      moss_image: {
        profiles: Object.fromEntries(["moss_image_base", "moss_image_sft"].map(id => [id, {
          available: params.get("mossHost") !== "missing",
          without_slg_available: params.get("mossHost") !== "missing",
          slg_available: params.get("mossHost") !== "missing",
          without_slg_reasons: params.get("mossHost") === "missing" ? ["MOSS host nodes or models are unavailable."] : [],
          slg_reasons: params.get("mossHost") === "missing" ? ["MOSS host nodes or models are unavailable."] : [],
        }])),
      },
      host_surfaces: ["standalone-web", "desktop"],
      features: {
        sidebarShell: true,
        capabilityBootstrap: true,
        parityMatrix: true,
        workflowTranslation: true,
        compatibilityLayer: true,
        txt2img: true,
        img2img: true,
        pngInfo: true,
        queue: false,
        xyzPlot: true,
      },
      tabs: [
        { id: "txt2img", title: "Txt2Img", state: "active", enabled: true },
        { id: "img2img", title: "Img2Img", state: "active", enabled: true },
        { id: "extras", title: "Extras", state: "active", enabled: true },
        { id: "pnginfo", title: "PNG Info", state: "active", enabled: true },
        { id: "queue", title: "Queue", state: "active", enabled: true },
      ],
      parity: {
        profiles: E2E_PARITY_PROFILES,
      },
      model_families: {
        contract_version: "f157-20260419",
        entries: E2E_MODEL_FAMILY_ENTRIES.map(
          ({ checkpoint_name: _checkpointName, vae_name: _vaeName, text_encoder_name: _textEncoderName, ...entry }) => entry,
        ),
      },
      z_image_controlnet: {
        contract_version: "z-image-control-map-20260713",
        available: true,
        model_patches: [
          {
            selector: "Z-Image/Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
            rookieui_support: "turbo_union_single_control",
          },
        ],
        control_map_contract: {
          explicit_preprocessed_field: "preprocessed_control_map",
          default_preprocessed: false,
          built_in_preprocessors: ["canny"],
          explicit_preprocessed_conditions: ["depth", "pose"],
          raw_rejected_conditions: ["depth", "pose"],
        },
      },
      routes: [
        "/rookieui/health",
        "/rookieui/bootstrap",
        "/rookieui/capabilities",
        "/rookieui/parity",
        "/rookieui/compatibility",
        "/rookieui/models",
        "/rookieui/presets",
        "/rookieui/queue",
        "/rookieui/xyz-plot/axes",
        "/rookieui/xyz-plot/estimate",
        "/rookieui/xyz-plot/run",
        "/rookieui/xyz-plot/sessions",
        "/rookieui/xyz-plot/sessions/{session_id}",
        "/rookieui/xyz-plot/sessions/{session_id}/cancel",
        "/rookieui/pnginfo/inspect",
        "/rookieui/generate/txt2img",
        "/rookieui/generate/img2img",
        "/rookieui/extras/run",
      ],
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

window.fetch = async (url, options = {}) => {
  if (rejectRootApiFetch && typeof url === "string" && url.startsWith("/rookieui/")) {
    window.__ROOKIEUI_E2E_REQUESTS__.rootFetchPaths.push(url);
    throw new TypeError(`Root-relative RookieUI API fetch rejected by E2E harness: ${url}`);
  }
  return handleE2EFetch(url, options);
};

const e2eRuntimeApi = runtimeApiFetch
  ? createMockComfyUIRuntimeApi({
      clientId: "e2e-runtime-api-client",
      fetchApi: (route, options = {}) => {
        const networkPath = apiURL(route);
        window.__ROOKIEUI_E2E_REQUESTS__.fetchApiRoutes.push(route);
        window.__ROOKIEUI_E2E_REQUESTS__.fetchApiNetworkPaths.push(networkPath);
        return handleE2EFetch(networkPath, options);
      },
    })
  : null;

const app = createMockComfyUIApp({
  sidebar,
  api: e2eRuntimeApi,
});
window.__ROOKIEUI_E2E_APP__ = app;
window.__ROOKIEUI_E2E_RUNTIME__ = e2eRuntimeApi
  ? {
      dispatch: (eventName, detail) => e2eRuntimeApi.dispatch(eventName, detail),
      listenerCount: () => e2eRuntimeApi.listenerCount(),
    }
  : null;
if (params.get("lifecycleSentinel") === "1") {
  Object.assign(document.querySelector(".sidebar-content-container").style, {
    minWidth: "211px", width: "377px", flexBasis: "13px",
  });
  Object.assign(document.querySelector(".side-bar-panel").style, {
    minWidth: "233px", width: "355px", flexBasis: "17px",
  });
  Object.assign(document.getElementById("mock-sidebar-tabs").style, {
    minWidth: "19px", width: "29px", flexBasis: "31px",
  });
}
if (params.get("agentSelection") === "1") {
  const toolbar = document.createElement("aside");
  toolbar.id = "mock-side-toolbar";
  toolbar.setAttribute("inert", "");
  toolbar.setAttribute("aria-hidden", "true");
  toolbar.style.maxWidth = "0px";
  toolbar.style.opacity = "0";
  toolbar.style.pointerEvents = "none";
  document.querySelector("main")?.prepend(toolbar);
}
await registerRookieUIBootstrapExtension({
  app,
  windowRef: window,
  documentRef: document,
  fetchImpl: window.fetch,
});

const root = document.getElementById("rookieui-root");
root.textContent = JSON.stringify(window.__ROOKIEUI_BOOTSTRAP__);
