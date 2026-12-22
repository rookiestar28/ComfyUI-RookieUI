import { beforeEach, describe, expect, test } from "vitest";

import { createDefaultCapabilities } from "../../web/rookieui_api.js";
import { renderRookieUISidebar } from "../../web/rookieui_sidebar_shell.js";

const CONTROLNET_MODEL = "synthetic_canny.safetensors";
const SD15 = {
  id: "sd15", title: "SD 1.5", profile: "sd15", checkpoint_name: "model.safetensors", vae_name: "Automatic",
  text_encoder_name: "Automatic", width: 512, height: 512, steps: 20, cfg_scale: 7, sampler_name: "euler",
  scheduler_name: "normal", seed: -1, batch_count: 1, batch_size: 1, clip_skip: 1, hires_enabled: false,
  hires_scale: 1.5, hires_steps: 10, hires_denoise: 0.35, hires_upscale_method: "bislerp",
  dtype_profile: "automatic", lora_name: "", lora_strength_model: 1, lora_strength_clip: 1,
};

function createBootstrapState(sent) {
  const submit = (surface) => async (payload) => {
    sent[surface].push(payload);
    return { ok: true, data: { mode: "translated", workflow_kind: `${surface}-sd15` } };
  };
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
      controlnet: [CONTROLNET_MODEL], embeddings: [], loras: [], upscale_models: [],
      default_checkpoint: "model.safetensors", default_vae: "Automatic", default_text_encoder: "Automatic",
    },
    presets: { presets: [SD15] },
    queue: { queue_remaining: 0, jobs: [] },
    fetchQueueRequest: async () => ({ ok: true, data: { queue_remaining: 0, jobs: [] } }),
    submitTxt2ImgRequest: submit("txt2img"),
    submitImg2ImgRequest: submit("img2img"),
  };
}

const element = (id) => document.getElementById(id);

function fire(node) {
  node.dispatchEvent(new Event("input", { bubbles: true }));
  node.dispatchEvent(new Event("change", { bubbles: true }));
}

function switchOn(id) {
  element(id).checked = true;
  fire(element(id));
}

function type(id, value) {
  element(id).value = value;
  fire(element(id));
}

function setUp(surface) {
  switchOn(`rookieui-${surface}-adetailer-enabled`);
  type(`rookieui-${surface}-adetailer-prompt-0`, `repair ${surface}`);
  switchOn(`rookieui-${surface}-controlnet-enabled-0`);
  type(`rookieui-${surface}-controlnet-model-0`, CONTROLNET_MODEL);
  type(`rookieui-${surface}-controlnet-weight-0`, "0.5");
}

const shown = (surface) => ({
  adetailer: element(`rookieui-${surface}-adetailer-enabled`).checked,
  prompt: element(`rookieui-${surface}-adetailer-prompt-0`).value,
  controlnet: element(`rookieui-${surface}-controlnet-enabled-0`).checked,
  model: element(`rookieui-${surface}-controlnet-model-0`).value,
  weight: element(`rookieui-${surface}-controlnet-weight-0`).value,
});

const expected = (surface) => ({
  adetailer: true, prompt: `repair ${surface}`, controlnet: true, model: CONTROLNET_MODEL, weight: "0.5",
});

async function generate(surface, sent) {
  element(`rookieui-${surface}-submit`).click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const { adetailer, controlnet_units: units } = sent[surface].at(-1);
  return { adetailer, units };
}

describe("reopening the sidebar", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    window.sessionStorage.clear();
  });

  test("shows and sends the stored ADetailer and ControlNet setup in both panes", async () => {
    const sent = { txt2img: [], img2img: [] };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const dispose = renderRookieUISidebar(container, createBootstrapState(sent));
    setUp("txt2img");
    const txt2img = await generate("txt2img", sent);
    element("rookieui-tab-img2img").click();
    type("rookieui-image-asset", "source.png");
    setUp("img2img");
    const img2img = await generate("img2img", sent);
    dispose();

    renderRookieUISidebar(container, createBootstrapState(sent));

    expect(shown("txt2img")).toEqual(expected("txt2img"));
    expect(shown("img2img")).toEqual(expected("img2img"));
    expect(await generate("txt2img", sent)).toEqual(txt2img);
    expect(await generate("img2img", sent)).toEqual(img2img);

    // One edit changes that field only; before the fix it replaced the whole stored setup with defaults.
    type("rookieui-txt2img-adetailer-prompt-0", "repair hands");
    const stored = JSON.parse(element("rookieui-adetailer").value);
    expect([stored.enabled, stored.units[0].enabled, stored.units[0].prompt]).toEqual([true, true, "repair hands"]);
  });
});
