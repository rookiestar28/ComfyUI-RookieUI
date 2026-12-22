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
const PRESETS = ["sd15", "flux", "z_image", "z_image_turbo", "qwen_image_edit", "flux_krea_dev", "qwen_image_21"];
const MODEL = "synthetic_canny.safetensors";
const HISTORY_JOB = { id: "job-1", status: "completed", reusable_outputs: ["history-image.png"] };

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
    clientId,
    runtimeApi: { addEventListener() {}, removeEventListener() {}, clientId },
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
    queue: { queue_remaining: 0, jobs: [HISTORY_JOB] },
    fetchQueueRequest: async () => ({ ok: true, data: { queue_remaining: 0, jobs: [HISTORY_JOB] } }),
    inspectPngInfoRequest: async () => ({ ok: true, data: inspected }),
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

// Hires, ADetailer and ControlNet, in that order.
const switchIds = (surface) => [
  surface === "txt2img" ? "rookieui-hires-enabled" : "rookieui-img2img-hires-enabled",
  `rookieui-${surface}-adetailer-enabled`,
  `rookieui-${surface}-controlnet-enabled-0`,
];
const switchStates = (surface = "txt2img") => switchIds(surface).map((id) => element(id).checked);
const greyStates = (surface = "txt2img") => switchIds(surface).map(greyed);

let caseNumber = 0;
let clientId;
let inspected;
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

function turnEverythingOn(surface = "txt2img") {
  const [hires, adetailer, controlnet] = switchIds(surface);
  setChecked(hires, true);
  setValue(hires.replace("-enabled", "-scale"), "1.8");
  setChecked(adetailer, true);
  setValue(`rookieui-${surface}-adetailer-prompt-0`, "repair eyes");
  setChecked(controlnet, true);
  setValue(`rookieui-${surface}-controlnet-model-0`, MODEL);
}

function setUpTarget(surface) {
  setChecked(`rookieui-${surface}-adetailer-enabled`, true);
  setValue(`rookieui-${surface}-adetailer-prompt-0`, "keep me");
  setChecked(`rookieui-${surface}-controlnet-enabled-0`, true);
}

const setupOf = (surface) => [
  element(`rookieui-${surface}-adetailer-enabled`).checked,
  element(`rookieui-${surface}-adetailer-prompt-0`).value,
  element(`rookieui-${surface}-controlnet-enabled-0`).checked,
];

// The inspector's answer arrives through PNG Info's own preview hand-off; Apply is its own button.
async function applyPngInfo(target, payload) {
  inspected = {
    source_type: "a1111", apply_targets: ["txt2img", "img2img"], target_form: "txt2img",
    payload, unsupported_fields: [], warnings: [],
  };
  element("rookieui-tab-pnginfo").click();
  document.dispatchEvent(new CustomEvent("rookieui:pnginfo:preview-handoff", {
    cancelable: true, detail: { image_data: "data:image/png;base64,ZmFrZQ==" },
  }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const button = element(`rookieui-pnginfo-apply-${target}`);
  expect(button.disabled).toBe(false);
  button.click();
}

beforeEach(() => {
  // The shell also keeps pane state in module memory, keyed by client id; a shared id carries it to the next case.
  clientId = `test-client-${caseNumber += 1}`;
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
      else if (id === "z_image_turbo") expect(got).toEqual([id, true, true, 1, "none"]);
      else if (HIRES_AND_ADETAILER.includes(id)) expect(got).toEqual([id, true, true, 0, "none"]);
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
    setUpTarget("txt2img");
    element("rookieui-tab-img2img").click();
  }

  function sendToTxt2Img() {
    element("rookieui-img2img-action-target").value = "txt2img";
    element("rookieui-img2img-apply-action-target").click();
  }

  test("a send from a model without a feature leaves the target setup alone", () => {
    mount();
    setUpTxt2ImgTarget();
    setValue("rookieui-img2img-preset", "qwen_image_edit");

    sendToTxt2Img();

    expect(setupOf("txt2img")).toEqual([true, "keep me", true]);
  });

  test.each([
    ["txt2img", "rookieui-preset", "rookieui-prompt"],
    ["img2img", "rookieui-img2img-preset", "rookieui-img2img-prompt"],
  ])("PNG Info from a model without a feature leaves the %s setup alone", async (target, presetId, promptId) => {
    mount();
    setUpTarget(target);

    await applyPngInfo(target, {
      profile: "flux", prompt: "from metadata", hires_enabled: false, adetailer: {}, controlnet_units: [],
    });

    expect(element(promptId).value).toBe("from metadata");
    expect(greyed(`rookieui-${target}-adetailer-enabled`)).toBe(true);
    setValue(presetId, "sd15");
    expect(setupOf(target)).toEqual([true, "keep me", true]);
  });

  test("an edit payload from PNG Info keeps the Txt2Img model and setup", async () => {
    mount();
    setUpTarget("txt2img");
    const shift = element("rookieui-shift").value;

    await applyPngInfo("txt2img", {
      profile: "qwen_image_edit", prompt: "from metadata", shift: 9,
      hires_enabled: false, adetailer: {}, controlnet_units: [],
    });

    // The profile select is not in the document; the request shows which model the pane holds.
    expect((await generate()).profile).toBe("sd15");
    expect(element("rookieui-preset").value).toBe("sd15");
    expect(element("rookieui-shift").value).toBe(shift);
    expect(element("rookieui-prompt").value).toBe("from metadata");
    expect(setupOf("txt2img")).toEqual([true, "keep me", true]);
  });

  // History reaches Img2Img only; no control sends a history entry to Txt2Img.
  test("a history image leaves the Img2Img setup alone", () => {
    mount();
    setUpTarget("img2img");

    element("rookieui-tab-queue").click();
    element("rookieui-reuse-img2img-0").click();

    expect(element("rookieui-image-asset").value).toBe("history-image.png");
    expect(setupOf("img2img")).toEqual([true, "keep me", true]);
  });

  test.each([
    [{ hires_enabled: false }, [false, true, true]],
    [{ adetailer: { enabled: false }, controlnet_units: [] }, [true, false, false]],
  ])("a payload value replaces the remembered switch: %o", async (values, expected) => {
    mount();
    turnEverythingOn();
    setValue("rookieui-preset", "flux");

    await applyPngInfo("txt2img", { profile: "sd15", ...values });

    expect(switchStates()).toEqual(expected);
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

  test("Img2Img greys them on an edit model, sends nothing and gives everything back", async () => {
    mount();
    element("rookieui-tab-img2img").click();
    setValue("rookieui-image-asset", "source.png");
    turnEverythingOn("img2img");

    setValue("rookieui-img2img-preset", "qwen_image_edit");

    expect(greyStates("img2img")).toEqual([true, true, true]);
    expect(switchStates("img2img")).toEqual([false, false, false]);
    expect(greyed("rookieui-img2img-adetailer-prompt-0")).toBe(true);
    expect(features(await generate("img2img"))).toEqual({ hires: false, adetailer: false, controlnet: 0 });

    setValue("rookieui-img2img-preset", "sd15");

    expect(greyStates("img2img")).toEqual([false, false, false]);
    expect(switchStates("img2img")).toEqual([true, true, true]);
    expect(element("rookieui-img2img-adetailer-prompt-0").value).toBe("repair eyes");
    expect(element("rookieui-img2img-hires-scale").value).toBe("1.8");
    expect(features(await generate("img2img"))).toEqual({ hires: true, adetailer: true, controlnet: 1 });
  });

  test("an ADetailer unit's own ControlNet is greyed where only ADetailer is taken", () => {
    mount();
    setValue("rookieui-preset", "z_image");

    expect(greyed("rookieui-txt2img-adetailer-controlnet-mode-0")).toBe(true);
    expect(greyed("rookieui-txt2img-adetailer-prompt-0")).toBe(false);
    expect(greyed("rookieui-txt2img-controlnet-enabled-0")).toBe(true);
  });

  test("z_image_turbo takes all three together, and one ControlNet unit", () => {
    mount();
    setValue("rookieui-preset", "z_image_turbo");

    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    expect(greyed("rookieui-hires-enabled")).toBe(false);
    expect(greyed("rookieui-txt2img-adetailer-enabled")).toBe(false);
    expect(element("rookieui-txt2img-controlnet-enabled-1").disabled).toBe(true);

    setChecked("rookieui-hires-enabled", true);
    setChecked("rookieui-txt2img-adetailer-enabled", true);
    expect(switchStates()).toEqual([true, true, true]);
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

  test("Send to Txt2Img from an edit model keeps the current Txt2Img model", async () => {
    mount();
    setValue("rookieui-preset", "z_image");
    element("rookieui-tab-img2img").click();
    setValue("rookieui-img2img-preset", "qwen_image_edit");
    expect(greyed("rookieui-img2img-adetailer-enabled")).toBe(true);
    setValue("rookieui-img2img-prompt", "from the edit tab");
    const shift = element("rookieui-shift").value;

    element("rookieui-img2img-action-target").value = "txt2img";
    element("rookieui-img2img-apply-action-target").click();

    expect((await generate()).profile).toBe("z_image");
    expect(element("rookieui-preset").value).toBe("z_image");
    expect(element("rookieui-shift").value).toBe(shift);
    expect(element("rookieui-prompt").value).toBe("from the edit tab");
  });

  // Two cases on purpose: the section left enabled and the Hires request are different faults.
  test("flux_krea_dev greys a Hires section that was switched on", () => {
    mount();
    setChecked("rookieui-hires-enabled", true);

    setValue("rookieui-preset", "flux_krea_dev");

    expect(greyed("rookieui-hires-enabled")).toBe(true);
  });

  test("flux_krea_dev is not asked for Hires that was switched on", async () => {
    mount();
    setChecked("rookieui-hires-enabled", true);
    expect((await generate()).hires_enabled).toBe(true);

    setValue("rookieui-preset", "flux_krea_dev");

    const request = await generate();
    expect(request.profile).toBe("flux_krea_dev");
    expect(request.hires_enabled).toBe(false);
  });

  test("qwen_image_21 is not sent a ControlNet unit that was set up on an SD model", async () => {
    mount();
    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    setValue("rookieui-txt2img-controlnet-model-0", MODEL);
    // The unit really is in the request before the model changes, so the case cannot pass on an empty setup.
    expect(features(await generate()).controlnet).toBe(1);

    setValue("rookieui-preset", "qwen_image_21");

    const request = await generate();
    expect(request.profile).toBe("qwen_image_21");
    expect(features(request).controlnet).toBe(0);
  });
});

describe("Z-Image Turbo: ADetailer beside ControlNet", () => {
  const mode = () => element("rookieui-txt2img-adetailer-controlnet-mode-0");
  const setMode = (value) => setValue("rookieui-txt2img-adetailer-controlnet-mode-0", value);
  const setModule = (value) => setValue("rookieui-txt2img-controlnet-module-0", value);
  const offModes = () => Array.from(mode().options).filter((option) => option.disabled).map((option) => option.value);

  test("the payload carries all three together", async () => {
    mount();
    setValue("rookieui-preset", "z_image_turbo");
    turnEverythingOn();

    expect(features(await generate())).toEqual({ hires: true, adetailer: true, controlnet: 1 });
  });

  test("custom is off, and repeating the unit needs Canny", () => {
    mount();
    setValue("rookieui-preset", "z_image_turbo");
    expect(offModes()).toEqual(["passthrough", "custom"]);

    setChecked("rookieui-txt2img-controlnet-enabled-0", true);
    setModule("depth");
    expect(offModes()).toEqual(["passthrough", "custom"]);
    setModule("canny");
    expect(offModes()).toEqual(["custom"]);
    expect(greyed("rookieui-txt2img-adetailer-controlnet-mode-0")).toBe(false);

    setValue("rookieui-preset", "sd15");
    expect(offModes()).toEqual([]);
  });

  test("a mode that cannot run shows none and returns when it can", async () => {
    mount();
    turnEverythingOn();
    setMode("passthrough");

    setValue("rookieui-preset", "z_image_turbo");
    setModule("depth");
    expect(mode().value).toBe("none");
    expect((await generate()).adetailer.units[0].controlnet.mode).toBe("none");

    setModule("canny");
    expect(mode().value).toBe("passthrough");
    expect((await generate()).adetailer.units[0].controlnet.mode).toBe("passthrough");

    setValue("rookieui-preset", "sd15");
    setMode("custom");
    setValue("rookieui-preset", "z_image_turbo");
    expect(mode().value).toBe("none");
    setValue("rookieui-preset", "sd15");
    expect(mode().value).toBe("custom");
  });

  test("a mode chosen by hand is not replaced later", () => {
    mount();
    setMode("custom");
    setValue("rookieui-preset", "z_image_turbo");
    setMode("none");

    setValue("rookieui-preset", "sd15");

    expect(mode().value).toBe("none");
  });

  test("payload rule: a repeat goes with a Canny unit only", () => {
    const sent = (module, detailMode) => stripUnsupportedFeatures({
      profile: "z_image_turbo",
      hires_enabled: true,
      adetailer: { enabled: true, units: [{ enabled: true, controlnet: { mode: detailMode, model: MODEL } }] },
      controlnet_units: [{ enabled: true, module }],
    }).adetailer.units[0].controlnet.mode;

    expect(sent("canny", "passthrough")).toBe("passthrough");
    expect(sent("depth", "passthrough")).toBe("none");
    expect(sent("canny", "custom")).toBe("none");
  });
});
