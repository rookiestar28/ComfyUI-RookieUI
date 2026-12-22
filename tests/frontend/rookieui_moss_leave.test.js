import { beforeEach, describe, expect, test } from "vitest";

import { createDefaultCapabilities } from "../../web/rookieui_api.js";
import { renderRookieUISidebar } from "../../web/rookieui_sidebar_shell.js";

const preset = (id) => ({
  id, title: id, profile: id, checkpoint_name: "model.safetensors", vae_name: "Automatic",
  text_encoder_name: "Automatic", width: 1024, height: 1024, steps: 20, cfg_scale: 4, sampler_name: "euler",
  scheduler_name: "normal", seed: -1, batch_count: 1, batch_size: 1, clip_skip: 1, hires_enabled: false,
  hires_scale: 1.5, hires_steps: 10, hires_denoise: 0.35, hires_upscale_method: "bislerp",
  dtype_profile: "automatic", lora_name: "", lora_strength_model: 1, lora_strength_clip: 1,
});

function createBootstrapState() {
  return {
    hostSurface: "desktop",
    clientId: "test-client",
    runtimeApi: { addEventListener() {}, removeEventListener() {}, clientId: "test-client" },
    capabilities: createDefaultCapabilities(),
    compatibility: {
      source: "test",
      samplers: [{ id: "euler", title: "Euler", default: true, tier: "core" }],
      schedulers: [{ id: "normal", title: "Normal", default: true, tier: "core" }],
      dtype_profiles: [{ id: "automatic", title: "Automatic", default: true, tier: "core" }],
      runtime_profiles: [{ id: "balanced", title: "Balanced", default: true, tier: "core" }],
      newer_family_profiles: [],
    },
    models: {
      source: "test", checkpoints: ["model.safetensors"], vae: ["Automatic"], text_encoders: ["Automatic"],
      embeddings: [], loras: [], upscale_models: [], default_checkpoint: "model.safetensors",
      default_vae: "Automatic", default_text_encoder: "Automatic",
    },
    presets: { presets: ["sd15", "moss_image_base", "flux2_dev", "z_image", "krea2_turbo"].map(preset) },
    queue: { queue_remaining: 0, jobs: [] },
    fetchQueueRequest: async () => ({ ok: true, data: { queue_remaining: 0, jobs: [] } }),
  };
}

const element = (id) => document.getElementById(id);

function selectPreset(id) {
  element("rookieui-preset").value = id;
  element("rookieui-preset").dispatchEvent(new Event("change", { bubbles: true }));
}

const disabledStates = (ids) => ids.map((id) => [id, element(id).disabled]);

describe("leaving a MOSS profile", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    window.sessionStorage.clear();
  });

  test.each([
    ["flux2_dev", ["rookieui-flux-guidance", "rookieui-template-lora-name", "rookieui-template-lora-enabled"]],
    ["z_image", ["rookieui-shift"]],
    ["krea2_turbo", ["rookieui-prompt-enhancement-enabled", "rookieui-template-lora-name"]],
  ])("gives the controls of %s back to their owner", (profile, ids) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    renderRookieUISidebar(container, createBootstrapState());
    const owned = [...ids, "rookieui-clip-skip"];

    selectPreset("moss_image_base");
    expect(disabledStates(owned)).toEqual(owned.map((id) => [id, true]));

    selectPreset(profile);
    expect(disabledStates(owned)).toEqual(owned.map((id) => [id, false]));
  });
});
