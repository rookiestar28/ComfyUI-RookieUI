import { beforeEach, describe, expect, test } from "vitest";

import { createDefaultCapabilities, DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES } from "../../web/rookieui_api.js";
import { renderRookieUISidebar } from "../../web/rookieui_sidebar_shell.js";
import {
  prepareIncomingPayload,
  resetFeatureSupportMemory,
  stripUnsupportedFeatures,
} from "../../web/sidebar_tabs/rookieui_feature_support.js";

// Hand-written, so it guards the data as well as the code.
const SD = ["sd15", "sdxl", "pony", "illustrious", "noob"];
const HIRES_AND_ADETAILER = ["anima", "z_image", "hidream_i1_fast", "hidream_i1_full", "hidream_i1_dev_fp8"];
const PRESETS = ["sd15", "flux", "z_image", "z_image_turbo", "qwen_image_edit"];
const MODEL = "synthetic_canny.safetensors";

const preset = (id) => ({
  id, title: id, profile: id, checkpoint_name: "model.safetensors", vae_name: "Automatic",
  text_encoder_name: "Automatic", width: 1024, height: 1024, steps: 20, cfg_scale: 4, sampler_name: "euler",
  scheduler_name: "normal", seed: -1, batch_count: 1, batch_size: 1, clip_skip: 1, hires_enabled: false,
  hires_scale: 1.5, hires_steps: 10, hires_denoise: 0.35, hires_upscale_method: "bislerp",
  dtype_profile: "automatic", lora_name: "", lora_strength_model: 1, lora_strength_clip: 1,
});

function createBootstrapState(sent) {
  const submit = (surface) => async (payload) => {
    sent[surface].push(payload);
    return { ok: true, data: { mode: "translated", workflow_kind: `${surface}-test` } };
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
      controlnet: [MODEL], embeddings: [], loras: [], upscale_models: [],
      default_checkpoint: "model.safetensors", default_vae: "Automatic", default_text_encoder: "Automatic",
    },
    presets: { presets: PRESETS.map(preset) },
    xyzPlot: {
      axes: Object.fromEntries(["hires_steps", "hires_upscaler", "steps"].map((axisId) => [axisId, {
        axis_id: axisId, title: axisId, support_tier: "direct", session_runner_support: true,
        mode_scopes: ["txt2img"], value_input_mode: "int_csv",
      }])),
    },
    queue: { queue_remaining: 0, jobs: [] },
    fetchQueueRequest: async () => ({ ok: true, data: { queue_remaining: 0, jobs: [] } }),
    submitTxt2ImgRequest: submit("txt2img"),
    submitImg2ImgRequest: submit("img2img"),
  };
}

const element = (id) => document.getElementById(id);
const change = (id, apply) => {
  apply(element(id));
  element(id).dispatchEvent(new Event("input", { bubbles: true }));
  element(id).dispatchEvent(new Event("change", { bubbles: true }));
};
const setChecked = (id, checked) => change(id, (node) => { node.checked = checked; });
const setValue = (id, value) => change(id, (node) => { node.value = value; });
const greyed = (id) => element(id).matches(":disabled");

const SWITCHES = [
  "rookieui-hires-enabled", "rookieui-txt2img-adetailer-enabled", "rookieui-txt2img-controlnet-enabled-0",
];
const switchStates = () => SWITCHES.map((id) => element(id).checked);
const greyStates = () => SWITCHES.map(greyed);

let sent;
let container;
let dispose;

function mount() {
  dispose = renderRookieUISidebar(container, createBootstrapState(sent));
}

async function generate(surface = "txt2img") {
  element(`rookieui-${surface}-submit`).click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  return sent[surface].at(-1);
}

const features = (payload) => ({
  hires: payload.hires_enabled,
  adetailer: Boolean(payload.adetailer?.enabled),
  controlnet: payload.controlnet_units.filter((unit) => unit.enabled !== false).length,
});

function turnEverythingOn() {
  setChecked("rookieui-hires-enabled", true);
  setValue("rookieui-hires-scale", "1.8");
  setChecked("rookieui-txt2img-adetailer-enabled", true);
  setValue("rookieui-txt2img-adetailer-prompt-0", "repair eyes");
  setChecked("rookieui-txt2img-controlnet-enabled-0", true);
  setValue("rookieui-txt2img-controlnet-model-0", MODEL);
}

beforeEach(() => {
  resetFeatureSupportMemory();
  document.body.innerHTML = "";
  window.sessionStorage.clear();
  sent = { txt2img: [], img2img: [] };
  container = document.createElement("div");
  document.body.appendChild(container);
});

describe("payload rule", () => {
  test("no profile of the manifest is sent a feature it does not take", () => {
    const everything = {
      hires_enabled: true,
      adetailer: { enabled: true, units: [{ enabled: true, controlnet: { mode: "custom", model: MODEL } }] },
      controlnet_units: [{ enabled: true }, { enabled: true }],
    };
    for (const { id } of DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES) {
      const payload = stripUnsupportedFeatures({ profile: id, ...everything });
      const got = [
        id,
        payload.hires_enabled,
        Boolean(payload.adetailer.enabled),
        payload.controlnet_units.length,
        payload.adetailer.units?.[0].controlnet.mode ?? null,
      ];
      if (SD.includes(id)) expect(got).toEqual([id, true, true, 2, "custom"]);
      else if (HIRES_AND_ADETAILER.includes(id) || id === "z_image_turbo") expect(got).toEqual([id, true, true, 0, "none"]);
      else expect(got).toEqual([id, false, false, 0, null]);
    }
  });

  test("z_image_turbo keeps one ControlNet unit when nothing else is on", () => {
    const payload = stripUnsupportedFeatures({
      profile: "z_image_turbo",
      hires_enabled: false,
      adetailer: { enabled: false },
      controlnet_units: [{ enabled: false }, { enabled: true, module: "canny" }, { enabled: true }],
    });

    expect(payload.controlnet_units).toEqual([{ enabled: true, module: "canny" }]);
  });

  test("an imported payload changes only the features its own model takes", () => {
    const features = { hires_enabled: false, hires_scale: 2, adetailer: {}, controlnet_units: [] };

    expect(prepareIncomingPayload({ profile: "flux", prompt: "p", ...features }))
      .toEqual({ profile: "flux", prompt: "p" });
    expect(prepareIncomingPayload({ profile: "z_image", ...features }))
      .toEqual({ profile: "z_image", hires_enabled: false, hires_scale: 2, adetailer: {} });
    expect(prepareIncomingPayload({ profile: "sd15", ...features })).toEqual({ profile: "sd15", ...features });
    expect(prepareIncomingPayload({ profile: "qwen_image_edit", prompt: "p", shift: 3 }, { keepModel: true }))
      .toEqual({ prompt: "p" });
    expect(prepareIncomingPayload({ image_asset: "a.png" })).toEqual({ image_asset: "a.png" });
  });
});

describe("imports and remembered switches", () => {
  function setUpTxt2ImgTarget() {
    setChecked("rookieui-txt2img-adetailer-enabled", true);
    setValue("rookieui-txt2img-adetailer-prompt-0", "keep me");
    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    element("rookieui-tab-img2img").click();
  }

  function sendToTxt2Img() {
    element("rookieui-img2img-action-target").value = "txt2img";
    element("rookieui-img2img-apply-action-target").click();
  }

  const targetSetup = () => [
    element("rookieui-txt2img-adetailer-enabled").checked,
    element("rookieui-txt2img-adetailer-prompt-0").value,
    element("rookieui-txt2img-controlnet-enabled-0").checked,
  ];

  test("a send from a model without a feature leaves the target setup alone", () => {
    mount();
    setUpTxt2ImgTarget();
    setValue("rookieui-img2img-preset", "qwen_image_edit");

    sendToTxt2Img();

    expect(targetSetup()).toEqual([true, "keep me", true]);
  });

  test("a send from a model with the feature replaces the target setup", () => {
    mount();
    setUpTxt2ImgTarget();
    setValue("rookieui-img2img-preset", "sd15");
    setChecked("rookieui-img2img-adetailer-enabled", true);
    setValue("rookieui-img2img-adetailer-prompt-0", "from img2img");

    sendToTxt2Img();

    expect(element("rookieui-txt2img-adetailer-prompt-0").value).toBe("from img2img");
  });

  test("a switch moved by hand is not brought back later", () => {
    mount();
    setChecked("rookieui-hires-enabled", true);
    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    setValue("rookieui-preset", "z_image_turbo");
    setChecked("rookieui-hires-enabled", false);
    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    setChecked("rookieui-txt2img-controlnet-enabled-0", false);

    setValue("rookieui-preset", "sd15");

    expect(element("rookieui-txt2img-controlnet-enabled-0").checked).toBe(false);
  });
});

describe("greyed sections", () => {
  test("an unsupporting model greys them, sends nothing and gives everything back", async () => {
    mount();
    turnEverythingOn();

    setValue("rookieui-preset", "flux");

    expect(greyStates()).toEqual([true, true, true]);
    expect(switchStates()).toEqual([false, false, false]);
    expect(greyed("rookieui-txt2img-adetailer-prompt-0")).toBe(true);
    expect(features(await generate())).toEqual({ hires: false, adetailer: false, controlnet: 0 });

    setValue("rookieui-preset", "sd15");

    expect(greyStates()).toEqual([false, false, false]);
    expect(switchStates()).toEqual([true, true, true]);
    expect(element("rookieui-txt2img-adetailer-prompt-0").value).toBe("repair eyes");
    expect(element("rookieui-hires-scale").value).toBe("1.8");
    expect(features(await generate())).toEqual({ hires: true, adetailer: true, controlnet: 1 });
  });

  test("an ADetailer unit's own ControlNet is greyed where only ADetailer is taken", () => {
    mount();
    setValue("rookieui-preset", "z_image");

    expect(greyed("rookieui-txt2img-adetailer-controlnet-mode-0")).toBe(true);
    expect(greyed("rookieui-txt2img-adetailer-prompt-0")).toBe(false);
    expect(greyed("rookieui-txt2img-controlnet-enabled-0")).toBe(true);
  });

  test("z_image_turbo takes ControlNet or the other two, and one unit", () => {
    mount();
    setValue("rookieui-preset", "z_image_turbo");

    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    expect(greyed("rookieui-hires-enabled")).toBe(true);
    expect(greyed("rookieui-txt2img-adetailer-enabled")).toBe(true);
    expect(element("rookieui-txt2img-controlnet-enabled-1").disabled).toBe(true);

    setChecked("rookieui-txt2img-controlnet-enabled-0", false);
    setChecked("rookieui-hires-enabled", true);
    expect(greyed("rookieui-txt2img-controlnet-enabled-0")).toBe(true);
    expect(greyed("rookieui-txt2img-adetailer-enabled")).toBe(false);
  });

  test("two units on arrive at z_image_turbo as one, and both return with an SD model", () => {
    mount();
    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    setChecked("rookieui-txt2img-controlnet-enabled-1", true);

    setValue("rookieui-preset", "z_image_turbo");
    const units = () => [0, 1].map((index) => element(`rookieui-txt2img-controlnet-enabled-${index}`).checked);
    expect(units()).toEqual([true, false]);

    setValue("rookieui-preset", "sd15");
    expect(units()).toEqual([true, true]);
  });

  test("the Hires axes cannot be chosen on an unsupporting model", () => {
    mount();
    setValue("rookieui-txt2img-xyz-plot-axis-x-select", "hires_steps");

    setValue("rookieui-preset", "flux");

    const select = element("rookieui-txt2img-xyz-plot-axis-x-select");
    expect(select.value).toBe("");
    expect(Array.from(select.options).filter((option) => option.disabled).map((option) => option.value))
      .toEqual(["hires_steps", "hires_upscaler"]);
  });

  test("a reopen while greyed keeps the stored setup and the switches for later", async () => {
    mount();
    turnEverythingOn();
    const before = features(await generate());
    setValue("rookieui-preset", "flux");
    dispose();

    mount();

    expect(greyStates()).toEqual([true, true, true]);
    setValue("rookieui-preset", "sd15");
    expect(switchStates()).toEqual([true, true, true]);
    expect(element("rookieui-txt2img-adetailer-prompt-0").value).toBe("repair eyes");
    expect(element("rookieui-txt2img-controlnet-model-0").value).toBe(MODEL);
    expect(features(await generate())).toEqual(before);
  });

  test("Send to Txt2Img from an edit model keeps the current Txt2Img model", () => {
    mount();
    setValue("rookieui-preset", "z_image");
    element("rookieui-tab-img2img").click();
    setValue("rookieui-img2img-preset", "qwen_image_edit");
    expect(greyed("rookieui-img2img-adetailer-enabled")).toBe(true);
    setValue("rookieui-img2img-prompt", "from the edit tab");
    const shift = element("rookieui-shift").value;

    element("rookieui-img2img-action-target").value = "txt2img";
    element("rookieui-img2img-apply-action-target").click();

    expect(element("rookieui-profile").value).toBe("z_image");
    expect(element("rookieui-preset").value).toBe("z_image");
    expect(element("rookieui-shift").value).toBe(shift);
    expect(element("rookieui-prompt").value).toBe("from the edit tab");
  });
});
