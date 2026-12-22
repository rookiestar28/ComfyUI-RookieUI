// Which of Hires, ControlNet and ADetailer the selected model takes, and what the sidebar does about it.
// The backend refuses an unsupported feature in any case; this keeps the form and the requests in step.
import { DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES } from "../api/rookieui_inventory_api.js";

const HIRES = "hires";
const CONTROLNET = "controlnet";
const ADETAILER = "adetailer";
const HIRES_AXIS_IDS = ["hires_steps", "hires_upscaler"];
// Controls that carry a value of one model. A payload from an image-edit model keeps them out of Txt2Img.
const MODEL_KEYS = [
  "profile", "checkpoint_name", "vae_name", "text_encoder_name", "dtype_profile", "shift", "flux_guidance",
  "prompt_enhancement_enabled", "template_lora_name", "template_lora_enabled", "template_lora_strength",
  "template_lora_trigger_word", "ideogram_mode", "moss_options",
];

// Module state on purpose: it survives closing and reopening the sidebar and is gone after a page reload.
const switchMemory = new Set();
const lastProfiles = new Map();
let registeredProfiles = null;
let offlineProfiles = null;

export function resetFeatureSupportMemory() {
  switchMemory.clear();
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
    title: String(profile?.title ?? profileId ?? ""),
    supported: new Set(declared),
    // Z-Image Turbo takes ControlNet alone: never beside Hires or ADetailer, and one unit only.
    exclusive: Boolean(profile?.exclusive_adjuncts?.includes(CONTROLNET)),
  };
}

export function stripUnsupportedFeatures(payload) {
  const { supported, exclusive } = resolveFeatureSupport(payload.profile);
  const next = { ...payload };
  if (!supported.has(HIRES)) next.hires_enabled = false;
  if (!supported.has(ADETAILER)) next.adetailer = {};
  const beside = exclusive && (next.hires_enabled === true || next.adetailer?.enabled === true);
  if (!supported.has(CONTROLNET) || beside) {
    next.controlnet_units = [];
  } else if (exclusive) {
    next.controlnet_units = (next.controlnet_units ?? []).filter((unit) => unit.enabled !== false).slice(0, 1);
  }
  // An ADetailer unit's own ControlNet counts as ControlNet.
  if ((!supported.has(CONTROLNET) || exclusive) && Array.isArray(next.adetailer?.units)) {
    next.adetailer = {
      ...next.adetailer,
      units: next.adetailer.units.map((unit) => ({ ...unit, controlnet: { ...unit.controlnet, mode: "none" } })),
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

export function createFeatureSupport({ elements, root, prefix, hiresSectionId, profileLookup }) {
  registeredProfiles = profileLookup;
  let started = false;
  let applying = false;
  let xyzShell = null;
  const all = (selector) => Array.from(root.querySelectorAll(selector));

  const apply = () => {
    const profileId = String(elements.profileState.value ?? "");
    const { title, supported, exclusive } = resolveFeatureSupport(profileId);
    const switches = {
      [HIRES]: [elements.hiresEnabled],
      [ADETAILER]: all(`input#${prefix}-adetailer-enabled`),
      [CONTROLNET]: all(`input[id^="${prefix}-controlnet-enabled-"]`),
    };
    const anyOn = (feature) => supported.has(feature) && switches[feature].some((input) => input.checked);
    const besideOn = () => exclusive && (anyOn(HIRES) || anyOn(ADETAILER));

    // Switches come back with a model that takes them, never because another switch was moved.
    if (lastProfiles.get(prefix) !== profileId) {
      lastProfiles.set(prefix, profileId);
      if (supported.has(HIRES)) turnBackOn(switches[HIRES]);
      if (supported.has(ADETAILER)) {
        restoreADetailer(switches[ADETAILER], all(`input[id^="${prefix}-adetailer-unit-enabled-"]`));
      }
      if (supported.has(CONTROLNET) && !besideOn()) turnBackOn(switches[CONTROLNET]);
    }

    const controlnet = supported.has(CONTROLNET) && !besideOn();
    const blocksOthers = exclusive && controlnet && anyOn(CONTROLNET);
    const available = {
      [HIRES]: supported.has(HIRES) && !blocksOthers,
      [ADETAILER]: supported.has(ADETAILER) && !blocksOthers,
      [CONTROLNET]: controlnet,
    };
    Object.entries(available).forEach(([feature, usable]) => {
      if (!usable) turnOff(switches[feature]);
    });

    const first = exclusive && controlnet ? switches[CONTROLNET].find((input) => input.checked) : null;
    if (first) turnOff(switches[CONTROLNET].filter((input) => input !== first));
    switches[CONTROLNET].forEach((input) => {
      input.disabled = Boolean(first) && input !== first;
      input.closest("label")?.classList.toggle("is-greyed", input.disabled);
    });

    greySection(root.querySelector(`#${hiresSectionId}`), !available[HIRES], title);
    greySection(root.querySelector(`#${prefix}-adetailer-section`), !available[ADETAILER], title);
    greySection(root.querySelector(`#${prefix}-controlnet-section`), !available[CONTROLNET], title);
    all(`details[id^="${prefix}-adetailer-controlnet-section-"]`).forEach((block) => {
      greySection(block, !supported.has(CONTROLNET) || exclusive, title);
    });
    xyzShell?.setUnavailableAxes?.(available[HIRES] ? [] : HIRES_AXIS_IDS);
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
    if (event.target?.type !== "checkbox") return;
    // A switch moved by hand replaces what was remembered for it. The module's own moves arrive while applying.
    if (!applying) switchMemory.delete(event.target.id);
    sync();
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
      if (payload.adetailer) switchMemory.delete(`${prefix}-adetailer-enabled`);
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
