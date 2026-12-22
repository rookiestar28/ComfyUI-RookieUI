import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { renderRookieUISidebar } from "../../web/rookieui_sidebar_shell.js";

// The same shape as the modularization regression test, plus a host that has a base path.
function createBootstrapState() {
  const preset = {
    id: "sd15", title: "SD 1.5", profile: "sd15", checkpoint_name: "model.safetensors",
    vae_name: "Automatic", text_encoder_name: "Automatic", width: 512, height: 512, steps: 28, cfg_scale: 7,
    sampler_name: "euler_ancestral", scheduler_name: "normal", seed: -1, batch_count: 1, batch_size: 1,
    clip_skip: 1, hires_enabled: false, hires_scale: 1.5, hires_steps: 14, hires_denoise: 0.35,
    hires_upscale_method: "bislerp", dtype_profile: "automatic",
  };
  const option = (id) => [{ id, title: id, default: true, tier: "core" }];
  return {
    hostSurface: "desktop",
    clientId: "test-client",
    runtimeApi: {
      clientId: "test-client",
      addEventListener() {},
      removeEventListener() {},
      apiURL: (path) => `/base/api${path}`,
    },
    capabilities: {
      shell_version: "0.1.0",
      parity: { profiles: [{ id: "sd15", title: "SD 1.5", base_family: "sd15", supports_clip_skip: true }] },
    },
    compatibility: {
      source: "test",
      samplers: option("euler_ancestral"),
      schedulers: option("normal"),
      dtype_profiles: option("automatic"),
      runtime_profiles: option("balanced"),
      newer_family_profiles: [],
    },
    models: {
      source: "test",
      checkpoints: ["model.safetensors"],
      vae: ["Automatic"],
      text_encoders: ["Automatic"],
      embeddings: [],
      loras: [],
      upscale_models: [],
      default_checkpoint: "model.safetensors",
      default_vae: "Automatic",
      default_text_encoder: "Automatic",
    },
    presets: { presets: [preset] },
    queue: { queue_remaining: 0, jobs: [] },
    fetchQueueRequest: async () => ({ ok: true, data: { queue_remaining: 0, jobs: [] } }),
  };
}

describe("img2img mask editor host URL", () => {
  let originalImage;
  let sources;

  beforeEach(() => {
    document.body.innerHTML = "";
    originalImage = global.Image;
    sources = [];
    global.Image = class RecordingImage {
      constructor() {
        this.naturalWidth = 256;
        this.naturalHeight = 256;
      }

      set src(value) {
        sources.push(value);
        queueMicrotask(() => this.onload?.());
      }
    };
  });

  afterEach(() => {
    global.Image = originalImage;
    document.body.replaceChildren();
  });

  test("the shell passes the host resolver to the mask editor", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    renderRookieUISidebar(container, createBootstrapState());
    container.querySelector("#rookieui-tab-img2img").click();

    const asset = container.querySelector("#rookieui-image-asset");
    asset.value = "shell source.png";
    asset.dispatchEvent(new Event("input", { bubbles: true }));
    container.querySelector("#rookieui-img2img-source-reset").click();

    await vi.waitFor(() => {
      expect(sources).toContain("/base/api/view?filename=shell%20source.png&subfolder=&type=output");
    });
  });
});
