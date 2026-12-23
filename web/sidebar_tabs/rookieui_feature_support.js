// Which of Hires, ControlNet and ADetailer the selected model takes, and what the sidebar does about it.
// The backend refuses an unsupported feature in any case; this keeps the form and the requests in step.
import { DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES } from "../api/rookieui_inventory_api.js";

const HIRES = "hires";
const CONTROLNET = "controlnet";
const ADETAILER = "adetailer";
const HIRES_AXIS_IDS = ["hires_steps", "hires_upscaler"];
const SAME_MODEL = "Use same checkpoint";
const MODEL_FOLDERS = ["checkpoints", "diffusion_models"];
// Controls that carry a value of one model. A payload from an image-edit model keeps them out of Txt2Img.
const MODEL_KEYS = [
  "profile", "checkpoint_name", "vae_name", "text_encoder_name", "dtype_profile", "shift", "flux_guidance",
  "prompt_enhancement_enabled", "template_lora_name", "template_lora_enabled", "template_lora_strength",
  "template_lora_trigger_word", "ideogram_mode", "moss_options",
];

// This model applies ControlNet as a patch: a detail pass can only repeat a Canny map of its own picture.
const PATCH_CONTROLNET_PROFILE = "z_image_turbo";
const usesCanny = (module) => String(module ?? "").toLowerCase().includes("canny");

// Module state on purpose: it survives closing and reopening the sidebar and is gone after a page reload.
const switchMemory = new Set();
const modeMemory = new Map();
// The model name a unit had in the other folder, by select and folder.
const modelMemory = new Map();
const lastProfiles = new Map();
let registeredProfiles = null;
let offlineProfiles = null;

export function resetFeatureSupportMemory() {
  switchMemory.clear();
  modeMemory.clear();
  modelMemory.clear();
  lastProfiles.clear();
  registeredProfiles = null;
}

function findProfile(profileId) {
  const key = String(profileId ?? "").trim().toLowerCase();
  offlineProfiles ??= new Map(DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES.flatMap((entry) =>
    [entry.id, ...(entry.aliases ?? [])].map((name) => [String(name).toLowerCase(), entry])));
  return registeredProfiles?.get?.(key) ?? offlineProfiles.get(key) ?? null;
}

export function resolveFeatureSupport(profileId) {
  const profile = findProfile(profileId);
  // Without a declared list, SD parity profiles take all three and every other profile none.
  const declared = Array.isArray(profile?.supported_adjuncts)
    ? profile.supported_adjuncts
    : profile?.support_tier === "parity" ? [HIRES, CONTROLNET, ADETAILER] : [];
  return {
    id: String(profile?.id ?? profileId ?? ""),
    title: String(profile?.title ?? profileId ?? ""),
    supported: new Set(declared),
    // ControlNet units the model takes at once; 0 means no limit of its own.
    unitLimit: Number(profile?.controlnet_unit_limit) || 0,
    // The folder an ADetailer unit's own model comes from; "" when a unit cannot have one.
    modelFolder: typeof profile?.adetailer_checkpoint_category === "string"
      ? profile.adetailer_checkpoint_category
      : profile?.support_tier === "parity" ? "checkpoints" : "",
  };
}

export function stripUnsupportedFeatures(payload) {
  const { id, supported, unitLimit, modelFolder } = resolveFeatureSupport(payload.profile);
  const next = { ...payload };
  if (!supported.has(HIRES)) next.hires_enabled = false;
  if (!supported.has(ADETAILER)) next.adetailer = {};
  if (!supported.has(CONTROLNET)) {
    next.controlnet_units = [];
  } else if (unitLimit) {
    next.controlnet_units = (next.controlnet_units ?? []).filter((unit) => unit.enabled !== false).slice(0, unitLimit);
  }
  // IMPORTANT: a hidden control keeps its value. A model that shows no Template LoRA takes none, and a switch
  // left on by the model before would be refused.
  const shown = findProfile(payload.profile);
  if (shown && !shown.template_lora_visible) {
    if ("template_lora_name" in next) next.template_lora_name = "";
    if ("template_lora_enabled" in next) next.template_lora_enabled = false;
    if ("template_lora_trigger_word" in next) next.template_lora_trigger_word = "";
  }
  if (!modelFolder && next.adetailer?.units?.some?.((unit) => unit.use_checkpoint)) {
    next.adetailer = {
      ...next.adetailer,
      units: next.adetailer.units.map((unit) => (unit.use_checkpoint ? { ...unit, use_checkpoint: false } : unit)),
    };
  }
  // An ADetailer unit's own ControlNet counts as ControlNet. The patch model can only repeat a Canny unit.
  const patch = id === PATCH_CONTROLNET_PROFILE;
  if ((!supported.has(CONTROLNET) || patch) && Array.isArray(next.adetailer?.units)) {
    const repeats = supported.has(CONTROLNET) && usesCanny(next.controlnet_units?.[0]?.module);
    next.adetailer = {
      ...next.adetailer,
      units: next.adetailer.units.map((unit) => (repeats && unit.controlnet?.mode === "passthrough"
        ? unit
        : { ...unit, controlnet: { ...unit.controlnet, mode: "none" } })),
    };
  }
  return next;
}

// What a pane applies from a payload of another model. `keepModel` is for Txt2Img, where an image-edit
// model cannot run: the current model stays and only the other settings are copied.
export function prepareIncomingPayload(payload, { keepModel = false } = {}) {
  if (!payload?.profile) return payload;
  const { supported } = resolveFeatureSupport(payload.profile);
  const dropped = new Set(keepModel && findProfile(payload.profile)?.image_edit_profile ? MODEL_KEYS : []);
  // IMPORTANT: a payload changes a feature only when its own model takes it. The builders send "off" for
  // the others, and applying that would replace the setup in the target with an empty one.
  if (!supported.has(HIRES)) Object.keys(payload).filter((key) => key.startsWith("hires_")).forEach((key) => dropped.add(key));
  if (!supported.has(CONTROLNET)) dropped.add("controlnet_units");
  if (!supported.has(ADETAILER)) dropped.add("adetailer");
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !dropped.has(key)));
}

// Hidden editor inputs follow change events, so every switch the module moves must send one.
function setSwitch(input, checked) {
  if (input.checked === checked) return;
  input.checked = checked;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function turnOff(inputs) {
  inputs.forEach((input) => {
    if (!input.checked) return;
    switchMemory.add(input.id);
    setSwitch(input, false);
  });
}

function turnBackOn(inputs) {
  inputs.forEach((input) => {
    if (switchMemory.delete(input.id)) setSwitch(input, true);
  });
}

function restoreADetailer(mains, unitSwitches) {
  if (!mains.some((input) => switchMemory.has(input.id))) return;
  const kept = unitSwitches.map((input) => input.checked);
  turnBackOn(mains);
  // IMPORTANT: the main switch turns unit 1 on when no unit is on; put the unit switches back after it.
  unitSwitches.forEach((input, index) => setSwitch(input, kept[index]));
}

function setMode(select, value) {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

// A mode the model cannot run shows "none" and returns when it can run again, as a switch does.
function restrictMode(select, allows) {
  Array.from(select.options).forEach((option) => {
    option.disabled = !allows(option.value);
  });
  const remembered = modeMemory.get(select.id);
  if (!allows(select.value)) {
    modeMemory.set(select.id, select.value);
    setMode(select, "none");
  } else if (remembered && allows(remembered)) {
    modeMemory.delete(select.id);
    setMode(select, remembered);
  }
}

// The list keeps every name and offers those of the model's folder, so a name that arrives with a payload is
// never lost before the model has changed.
function restrictModel(select, folder, models) {
  const diffusion = new Set(models?.diffusion_models ?? []);
  const checkpoints = new Set(models?.checkpoints ?? []);
  const allows = (name) => name === SAME_MODEL || (folder === "diffusion_models"
    ? diffusion.has(name)
    : !diffusion.has(name) || checkpoints.has(name));
  Array.from(select.options).forEach((option) => {
    option.hidden = !allows(option.value);
    option.disabled = option.hidden;
  });
  const key = `${select.id}:${folder}`;
  const remembered = modelMemory.get(key);
  const returns = Boolean(remembered) && allows(remembered);
  if (!allows(select.value)) {
    const other = MODEL_FOLDERS.find((name) => name !== folder);
    if (select.value) modelMemory.set(`${select.id}:${other}`, select.value);
    modelMemory.delete(key);
    setMode(select, returns ? remembered : SAME_MODEL);
  } else if (returns && select.value === SAME_MODEL) {
    modelMemory.delete(key);
    setMode(select, remembered);
  }
}

function fieldsetAround(section) {
  if (section.parentElement?.matches("fieldset.rookieui-shell__feature")) return section.parentElement;
  const fieldset = section.ownerDocument.createElement("fieldset");
  fieldset.className = "rookieui-shell__feature";
  section.before(fieldset);
  fieldset.appendChild(section);
  return fieldset;
}

// IMPORTANT: only the fieldset is disabled. The editors and the mode rules own the controls' own
// `disabled` values and set them on events; saving and restoring those here would write stale values back.
function greySection(section, unavailable, title) {
  if (!section) return;
  fieldsetAround(section).disabled = unavailable;
  section.classList.toggle("is-unsupported", unavailable);
  const row = section.querySelector("summary");
  if (unavailable) row?.setAttribute("title", `Not available with ${title}`);
  else row?.removeAttribute("title");
  // A disabled fieldset does not reach elements that are focusable by tabindex alone.
  section.querySelectorAll("[tabindex]:not(button, input, select, textarea, summary)").forEach((node) => {
    if (unavailable) {
      node.dataset.tabindexBeforeGrey ??= node.getAttribute("tabindex");
      node.setAttribute("tabindex", "-1");
    } else if (node.dataset.tabindexBeforeGrey !== undefined) {
      node.setAttribute("tabindex", node.dataset.tabindexBeforeGrey);
      delete node.dataset.tabindexBeforeGrey;
    }
  });
}

export function createFeatureSupport({ elements, root, prefix, hiresSectionId, profileLookup, models }) {
  registeredProfiles = profileLookup;
  let started = false;
  let applying = false;
  let xyzShell = null;
  const all = (selector) => Array.from(root.querySelectorAll(selector));

  const apply = () => {
    const profileId = String(elements.profileState.value ?? "");
    const { id, title, supported, unitLimit, modelFolder } = resolveFeatureSupport(profileId);
    const ownModels = all(`input[id^="${prefix}-adetailer-use-checkpoint-"]`);
    const switches = {
      [HIRES]: [elements.hiresEnabled],
      [ADETAILER]: all(`input#${prefix}-adetailer-enabled`),
      [CONTROLNET]: all(`input[id^="${prefix}-controlnet-enabled-"]`),
    };
    // Switches come back with a model that takes them, never because another switch was moved.
    if (lastProfiles.get(prefix) !== profileId) {
      lastProfiles.set(prefix, profileId);
      if (supported.has(HIRES)) turnBackOn(switches[HIRES]);
      if (supported.has(ADETAILER)) {
        restoreADetailer(switches[ADETAILER], all(`input[id^="${prefix}-adetailer-unit-enabled-"]`));
      }
      if (supported.has(CONTROLNET)) turnBackOn(switches[CONTROLNET]);
      if (modelFolder) turnBackOn(ownModels);
    }

    Object.entries(switches).forEach(([feature, inputs]) => {
      if (!supported.has(feature)) turnOff(inputs);
    });

    if (!modelFolder) turnOff(ownModels);
    ownModels.forEach((input) => {
      input.disabled = !modelFolder;
      input.closest("label")?.classList.toggle("is-greyed", input.disabled);
    });
    if (modelFolder) {
      all(`select[id^="${prefix}-adetailer-checkpoint-name-"]`)
        .forEach((select) => restrictModel(select, modelFolder, models));
    }

    const kept = unitLimit && supported.has(CONTROLNET)
      ? switches[CONTROLNET].filter((input) => input.checked).slice(0, unitLimit)
      : [];
    const full = unitLimit > 0 && kept.length === unitLimit;
    if (full) turnOff(switches[CONTROLNET].filter((input) => !kept.includes(input)));
    switches[CONTROLNET].forEach((input) => {
      input.disabled = full && !kept.includes(input);
      input.closest("label")?.classList.toggle("is-greyed", input.disabled);
    });

    greySection(root.querySelector(`#${hiresSectionId}`), !supported.has(HIRES), title);
    greySection(root.querySelector(`#${prefix}-adetailer-section`), !supported.has(ADETAILER), title);
    greySection(root.querySelector(`#${prefix}-controlnet-section`), !supported.has(CONTROLNET), title);
    all(`details[id^="${prefix}-adetailer-controlnet-section-"]`).forEach((block) => {
      greySection(block, !supported.has(CONTROLNET), title);
    });
    if (supported.has(CONTROLNET)) {
      // The patch model takes no ControlNet model in a detail pass, and repeats the primary unit with Canny only.
      const primary = switches[CONTROLNET].find((input) => input.checked);
      const unit = primary?.id.slice(primary.id.lastIndexOf("-") + 1);
      const module = primary ? root.querySelector(`#${prefix}-controlnet-module-${unit}`)?.value : "";
      const allows = (mode) => id !== PATCH_CONTROLNET_PROFILE || mode === "none"
        || (mode === "passthrough" && usesCanny(module));
      all(`select[id^="${prefix}-adetailer-controlnet-mode-"]`).forEach((select) => restrictMode(select, allows));
    }
    xyzShell?.setUnavailableAxes?.(supported.has(HIRES) ? [] : HIRES_AXIS_IDS);
  };

  // IMPORTANT: nothing may move before the pane has restored its stored state. A sync on the default
  // profile would bring remembered switches back, and the restore would then overwrite them for good.
  const sync = () => {
    if (!started || applying) return;
    applying = true;
    try {
      apply();
    } finally {
      applying = false;
    }
  };

  root.addEventListener("change", (event) => {
    const id = String(event.target?.id ?? "");
    const checkbox = event.target?.type === "checkbox";
    const mode = id.startsWith(`${prefix}-adetailer-controlnet-mode-`);
    // A switch or mode moved by hand replaces what was remembered for it. The module's own moves arrive while applying.
    if (!applying) {
      if (checkbox) switchMemory.delete(id);
      if (mode) modeMemory.delete(id);
      if (id.startsWith(`${prefix}-adetailer-checkpoint-name-`)) {
        modelMemory.delete(`${id}:${resolveFeatureSupport(elements.profileState.value).modelFolder}`);
      }
    }
    // The primary unit's preprocessor decides whether a detail pass can repeat it.
    if (checkbox || mode || id.startsWith(`${prefix}-controlnet-`)) sync();
  });

  return {
    sync,
    // Called once, after the pane has restored its stored state.
    start() {
      started = true;
      sync();
    },
    // Values that arrive with a payload replace what was remembered for them.
    forget(payload) {
      if ("hires_enabled" in payload) switchMemory.delete(elements.hiresEnabled.id);
      if (payload.adetailer) {
        switchMemory.delete(`${prefix}-adetailer-enabled`);
        all(`select[id^="${prefix}-adetailer-controlnet-mode-"]`).forEach((node) => modeMemory.delete(node.id));
      }
      if (Array.isArray(payload.controlnet_units)) {
        all(`input[id^="${prefix}-controlnet-enabled-"]`).forEach((input) => switchMemory.delete(input.id));
      }
    },
    set xyz(shell) {
      xyzShell = shell;
      sync();
    },
  };
}
