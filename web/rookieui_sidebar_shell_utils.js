import { setIcon } from "./rookieui_icons_deps.js";

export function appendTextElement(parent, tagName, className, text, id = "") {
  const node = document.createElement(tagName);
  if (className) {
    node.className = className;
  }
  if (id) {
    node.id = id;
  }
  node.textContent = text;
  parent.appendChild(node);
  return node;
}

export function buildProfileLookup(capabilities) {
  const profiles = capabilities.parity?.profiles ?? [];
  const familyEntries = capabilities.model_families?.entries ?? [];
  const lookup = new Map();
  profiles.forEach((profile) => {
    lookup.set(profile.id, profile);
  });
  familyEntries.forEach((entry) => {
    if (!entry || !entry.id) {
      return;
    }
    const merged = {
      ...(lookup.get(entry.id) ?? {}),
      id: entry.id,
      title: entry.title,
      base_family: entry.translation_base_family || entry.public_base_family || "",
      public_base_family: entry.public_base_family || "",
      // CRITICAL: a real host's parity profiles carry neither mode. Left out here, every model reads as
      // generic/encoded and the page offers a Schedule Type and a Negative Prompt that the model ignores.
      scheduler_control_mode: String(entry.scheduler_control_mode || lookup.get(entry.id)?.scheduler_control_mode || "generic"),
      negative_prompt_mode: String(entry.negative_prompt_mode || lookup.get(entry.id)?.negative_prompt_mode || "encoded"),
      text_encoder_visible: Boolean(entry.text_encoder_visible),
      shift_visible: Boolean(entry.shift_visible),
      default_shift: entry.default_shift ?? null,
      flux_guidance_visible: Boolean(entry.flux_guidance_visible),
      default_flux_guidance: entry.default_flux_guidance ?? null,
      prompt_enhancement_visible: Boolean(entry.prompt_enhancement_visible),
      default_prompt_enhancement_enabled: Boolean(entry.default_prompt_enhancement_enabled),
      default_moss_slg_enabled: typeof entry.default_moss_slg_enabled === "boolean" ? entry.default_moss_slg_enabled : null,
      edit_megapixels_visible: Boolean(entry.edit_megapixels_visible),
      default_edit_megapixels: entry.default_edit_megapixels ?? null,
      template_lora_visible: Boolean(entry.template_lora_visible),
      template_lora_override_allowed: Boolean(entry.template_lora_override_allowed),
      official_template_lora_label: entry.official_template_lora_label || "",
      default_template_lora_enabled: Boolean(entry.default_template_lora_enabled),
      default_template_lora_strength: Number(entry.default_template_lora_strength ?? 1),
      default_template_lora_trigger_word: String(entry.default_template_lora_trigger_word ?? ""),
      template_lora_trigger_visible: Boolean(entry.template_lora_trigger_visible),
      primary_model_category: entry.primary_model_category || "",
      support_tier: entry.support_tier || "",
      supported_adjuncts: Array.isArray(entry.supported_adjuncts) ? entry.supported_adjuncts : undefined,
      controlnet_unit_limit: Number(entry.controlnet_unit_limit ?? 0),
      adetailer_checkpoint_category: typeof entry.adetailer_checkpoint_category === "string"
        ? entry.adetailer_checkpoint_category : undefined,
      max_dimension: Number(entry.max_dimension) || 2048,
      dimension_step: Number(entry.dimension_step) || 8,
      max_area_megapixels: Number(entry.max_area_megapixels) || 0,
      max_edit_megapixels: Number(entry.max_edit_megapixels) || 8,
      experimental: Boolean(entry.experimental),
      compatibility_summary: entry.compatibility_summary || "",
      image_edit_profile: Boolean(entry.image_edit_profile),
      request_contract_surface: String(entry.request_contract_surface || "").trim().toLowerCase(),
      reference_input_mode: String(entry.reference_input_mode || "").trim().toLowerCase(),
      max_direct_references: Number(entry.max_direct_references ?? 0) || 0,
      encoder_family: String(entry.encoder_family || "").trim().toLowerCase(),
      template_lora_chain_mode: String(entry.template_lora_chain_mode || "").trim().toLowerCase(),
      ideogram_modes: Array.isArray(entry.ideogram_modes)
        ? entry.ideogram_modes.map((mode) => String(mode ?? "").trim().toLowerCase()).filter(Boolean)
        : [],
      default_ideogram_mode: String(entry.default_ideogram_mode || "").trim().toLowerCase(),
      aliases: Array.isArray(entry.aliases) ? entry.aliases : [],
      available_surface_flows: Array.isArray(entry.available_surface_flows)
        ? entry.available_surface_flows.map((flow) => String(flow ?? "").trim().toLowerCase()).filter(Boolean)
        : ["txt2img", "img2img"],
    };
    lookup.set(entry.id, merged);
    (Array.isArray(entry.aliases) ? entry.aliases : []).forEach((alias) => {
      const normalizedAlias = String(alias ?? "").trim().toLowerCase();
      if (normalizedAlias) {
        lookup.set(normalizedAlias, merged);
      }
    });
  });
  return lookup;
}

const sizeLimits = (profile) => ({
  maximum: Number(profile?.max_dimension) || 2048,
  step: Number(profile?.dimension_step) || 8,
  areaMegapixels: Number(profile?.max_area_megapixels) || 0,
});

export function applySizeLimits(profile, { sizeInputs = [], editMegapixelsInput = null } = {}) {
  const { maximum, step } = sizeLimits(profile);
  sizeInputs.forEach((input) => {
    if (!input) return;
    input.max = String(maximum);
    input.step = String(step);
  });
  if (editMegapixelsInput) editMegapixelsInput.max = String(Number(profile?.max_edit_megapixels) || 8);
  // IMPORTANT: a range input clamps to the limit it had when a value was written; copy the number fields again.
  sizeInputs.forEach((input) => input?.__syncBinding?.());
}

// For a size that came from somewhere else (a restore, a transfer): the model's own preset size needs no fitting.
export function fitSizeToProfile(profile, widthInput, heightInput) {
  const width = Number(widthInput?.value);
  const height = Number(heightInput?.value);
  if (!profile || !(width > 0) || !(height > 0)) return "";
  const { maximum, step, areaMegapixels } = sizeLimits(profile);
  const area = areaMegapixels * 1024 * 1024;
  const scale = Math.min(1, maximum / Math.max(width, height), area ? Math.sqrt(area / (width * height)) : 1);
  const fit = (side) => Math.max(64, Math.min(maximum, Math.floor((side * scale) / step + 1e-9) * step));
  const [fittedWidth, fittedHeight] = [fit(width), fit(height)];
  if (fittedWidth === width && fittedHeight === height) return "";
  widthInput.value = String(fittedWidth);
  heightInput.value = String(fittedHeight);
  widthInput.__syncBinding?.();
  heightInput.__syncBinding?.();
  const areaNote = areaMegapixels ? `, ${areaMegapixels} MP` : "";
  return `Size set to ${fittedWidth} x ${fittedHeight}: ${profile.title} allows up to ${maximum} a side${areaNote}, in steps of ${step}.`;
}

// The controls both generation panes hand to the visibility sync; a pane fills in the field nodes as it builds them.
export function createAdvancedParameterControls(elements) {
  return {
    schedulerField: null,
    schedulerInput: elements.scheduler,
    negativePromptField: null,
    negativePromptInput: elements.negativePrompt,
    negativePromptWorkbench: null,
    shiftField: null,
    shiftInput: elements.shift,
    fluxGuidanceField: null,
    fluxGuidanceInput: elements.fluxGuidance,
    promptEnhancementField: null,
    promptEnhancementInput: elements.promptEnhancementEnabled,
    sizeInputs: [elements.width, elements.widthSlider, elements.height, elements.heightSlider],
  };
}

// A restored or transferred size can pass what this model takes; a preset's own size never does.
// CRITICAL: fit before capture(). The state lock puts its snapshot back when the page is opened, so a size
// fitted after the capture is undone there, after it was announced, and Generate is refused.
export function announceFittedSize(profileLookup, elements, statusNode) {
  const note = fitSizeToProfile(profileLookup.get(elements.profileState.value), elements.width, elements.height);
  if (note) statusNode.textContent = note;
  return note;
}

export function formatGenerationWarnings(resultData) {
  const warnings = resultData?.normalized_request?.prompt_warnings ?? resultData?.warnings ?? [];
  const firstWarning = Array.isArray(warnings) ? String(warnings.find(Boolean) ?? "").trim() : "";
  return firstWarning ? `Warning: ${firstWarning}` : "";
}

export function readOptionalNumericControl(input) {
  const rawValue = String(input?.value ?? "").trim();
  return rawValue ? Number(rawValue) : null;
}

export function readEffectivePromptControls(elements) {
  return {
    // CRITICAL: a hidden Negative Prompt keeps its text; a disabled control must add nothing to a request.
    negative_prompt: elements.negativePrompt.disabled ? "" : elements.negativePrompt.value,
    scheduler_name: elements.scheduler.disabled ? "" : elements.scheduler.value,
  };
}

export function syncEffectiveControls(profile, controls) {
  const syncControl = (fieldNode, inputNode, mode, supportedMode, companionNode = null, keepsValue = false) => {
    if (!fieldNode || !inputNode) return;
    const supported = mode === supportedMode;
    fieldNode.hidden = !supported;
    inputNode.hidden = !supported;
    inputNode.disabled = !supported;
    inputNode.dataset.executionMode = mode;
    if (companionNode) companionNode.hidden = !supported;
    // IMPORTANT: typed text stays while its field is hidden, for the way back. Every request builder must therefore
    // send nothing from a disabled control.
    if (!supported && !keepsValue) {
      inputNode.value = "";
      inputNode.__syncBinding?.();
    }
  };
  syncControl(controls.schedulerField, controls.schedulerInput, String(profile?.scheduler_control_mode ?? "generic"), "generic");
  syncControl(
    controls.negativePromptField,
    controls.negativePromptInput,
    String(profile?.negative_prompt_mode ?? "encoded"),
    "encoded",
    controls.negativePromptWorkbench,
    true,
  );
}

export function readImg2ImgReferencePayload(elements) {
  const imageEditProfile = String(elements.imageEditProfile?.value ?? "").trim().toLowerCase() === "true";
  const maxDirectReferences = Math.max(0, Number(elements.maxDirectReferences?.value ?? 0) || 0);
  const selectedMainSlot = Math.max(0, Number(elements.mainReferenceIndex?.value ?? 0) || 0);
  const orderedReferenceSlots = imageEditProfile
    ? [
        { image_asset: String(elements.imageAsset?.value ?? "").trim(), image_data: String(elements.imageData?.value ?? "").trim() },
        { image_asset: String(elements.referenceAsset2?.value ?? "").trim(), image_data: String(elements.referenceData2?.value ?? "").trim() },
        { image_asset: String(elements.referenceAsset3?.value ?? "").trim(), image_data: String(elements.referenceData3?.value ?? "").trim() },
      ].slice(0, Math.max(1, maxDirectReferences || 1))
    : [];
  const referenceImages = [];
  let mainReferenceIndex = imageEditProfile ? -1 : 0;
  orderedReferenceSlots.forEach((entry, slotIndex) => {
    if (!entry.image_asset && !entry.image_data) {
      return;
    }
    if (slotIndex === selectedMainSlot) {
      mainReferenceIndex = referenceImages.length;
    }
    referenceImages.push(entry);
  });
  return {
    imageEditProfile,
    selectedMainSlot,
    referenceImages,
    mainReferenceIndex,
  };
}

export function buildFeatureList(parent, features) {
  const list = document.createElement("ul");
  list.className = "rookieui-shell__list";
  list.id = "rookieui-feature-list";

  Object.entries(features).forEach(([featureName, enabled]) => {
    const item = document.createElement("li");
    item.className = "rookieui-shell__list-item";
    item.textContent = `${featureName}: ${enabled ? "enabled" : "planned"}`;
    list.appendChild(item);
  });

  parent.appendChild(list);
}

export function buildTabList(parent, tabs) {
  const list = document.createElement("ul");
  list.className = "rookieui-shell__list";
  list.id = "rookieui-tab-list";

  tabs.forEach((tab) => {
    const item = document.createElement("li");
    item.className = "rookieui-shell__list-item";
    item.textContent = `${tab.title} (${tab.state})`;
    list.appendChild(item);
  });

  parent.appendChild(list);
}

export function buildParityList(parent, profiles) {
  const list = document.createElement("ul");
  list.className = "rookieui-shell__list";
  list.id = "rookieui-parity-profile-list";

  profiles.forEach((profile) => {
    const item = document.createElement("li");
    item.className = "rookieui-shell__list-item";
    item.textContent = `${profile.title}: ${profile.base_family} / ${profile.default_sampler} / ${profile.default_scheduler}`;
    list.appendChild(item);
  });

  parent.appendChild(list);
}

export function buildCompatibilityList(parent, entries, id, formatter) {
  const list = document.createElement("ul");
  list.className = "rookieui-shell__list";
  list.id = id;

  entries.forEach((entry) => {
    const item = document.createElement("li");
    item.className = "rookieui-shell__list-item";
    item.textContent = formatter(entry);
    list.appendChild(item);
  });

  parent.appendChild(list);
}

export function createField(parent, labelText, input) {
  const field = document.createElement("label");
  field.className = "rookieui-shell__field";
  const label = document.createElement("span");
  label.className = "rookieui-shell__field-label";
  label.textContent = labelText;
  field.appendChild(label);
  field.appendChild(input);
  parent.appendChild(field);
  return field;
}

export function syncBoundControls(controls) {
  const invoked = new Set();
  controls.forEach((control) => {
    const syncBinding = control?.__syncBinding;
    if (typeof syncBinding === "function" && !invoked.has(syncBinding)) {
      invoked.add(syncBinding);
      syncBinding();
    }
  });
}

export function createInlineCheckboxField(parent, labelText, input) {
  const field = document.createElement("label");
  field.className = "rookieui-shell__inline-checkbox-field";
  const label = document.createElement("span");
  label.className = "rookieui-shell__field-label";
  label.textContent = labelText;
  const toggle = document.createElement("span");
  toggle.className = "rookieui-shell__checkbox-toggle";
  input.setAttribute("role", "switch");
  input.classList.add("rookieui-shell__switch");
  toggle.appendChild(input);
  field.appendChild(label);
  field.appendChild(toggle);
  parent.appendChild(field);
  return field;
}

export function preventSummaryToggleOnCheckbox(toggleInput) {
  if (!toggleInput) {
    return;
  }
  const stopToggle = (event) => {
    event.stopPropagation();
  };
  toggleInput.addEventListener("click", stopToggle);
  toggleInput.addEventListener("mousedown", stopToggle);
  toggleInput.addEventListener("keydown", stopToggle);
}

export function createHiresFixSection(parent, sectionId, hiresEnabledInput, titleText = "Hires. fix") {
  const section = document.createElement("details");
  section.className = "rookieui-shell__section rookieui-shell__section--soft rookieui-shell__hires";
  section.id = sectionId;
  parent.appendChild(section);

  const summary = document.createElement("summary");
  summary.className = "rookieui-shell__hires-summary";
  section.appendChild(summary);

  const header = document.createElement("div");
  header.className = "rookieui-shell__hires-header";
  summary.appendChild(header);

  const toggle = document.createElement("label");
  toggle.className = "rookieui-shell__hires-toggle";
  hiresEnabledInput.setAttribute("aria-label", "Enable Hires fix");
  hiresEnabledInput.title = "Enable Hires fix";
  hiresEnabledInput.setAttribute("role", "switch");
  hiresEnabledInput.classList.add("rookieui-shell__switch");
  toggle.appendChild(hiresEnabledInput);
  header.appendChild(toggle);
  preventSummaryToggleOnCheckbox(hiresEnabledInput);

  appendTextElement(header, "span", "rookieui-shell__section-title", titleText);
  setIcon(appendTextElement(header, "span", "rookieui-shell__hires-caret", "", ""), "chevron-right");

  const grid = document.createElement("div");
  grid.className = "rookieui-shell__grid rookieui-shell__grid--two-column";
  section.appendChild(grid);
  return grid;
}

export function installExplicitFormSubmitShortcuts(form) {
  if (!form) {
    return;
  }
  form.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter") {
        return;
      }
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      const textarea = target.closest("textarea");
      if (textarea) {
        if (event.ctrlKey) {
          // IMPORTANT: plain Enter must keep textarea editing semantics; only Ctrl+Enter is an explicit generate shortcut.
          event.preventDefault();
          form.requestSubmit?.();
        }
        return;
      }
      const submitCandidate = target.closest(
        "input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"range\"]):not([type=\"submit\"]), select",
      );
      if (!submitCandidate) {
        return;
      }
      // CRITICAL: do not allow browser default Enter submit from parameter inputs/selects; it causes accidental generation while editing fields.
      event.preventDefault();
      if (event.ctrlKey) {
        form.requestSubmit?.();
      }
    },
    true,
  );
}

export function createInput(type, id, value = "", options = {}) {
  const input = document.createElement("input");
  input.className = options.className ?? "rookieui-shell__input";
  input.type = type;
  input.id = id;
  input.value = value;
  if (type === "number" || type === "range") {
    // CRITICAL: browser number inputs default to integer stepping; float-capable controls need explicit step metadata.
    input.step = String(options.step ?? 1);
    if (options.min !== undefined) {
      input.min = String(options.min);
    }
    if (options.max !== undefined) {
      input.max = String(options.max);
    }
    if (type === "number") {
      input.inputMode = options.inputMode ?? (String(input.step).includes(".") ? "decimal" : "numeric");
    }
  }
  return input;
}

export function createCheckbox(id, checked = false) {
  const input = document.createElement("input");
  input.className = "rookieui-shell__checkbox";
  input.type = "checkbox";
  input.id = id;
  input.checked = checked;
  return input;
}

export function createTextarea(id, value = "", rows = 4, options = {}) {
  const input = document.createElement("textarea");
  input.className = options.className ?? "rookieui-shell__textarea";
  input.id = id;
  input.rows = rows;
  input.value = value;
  return input;
}

export function createSelect(id, options, selectedValue, selectOptions = {}) {
  const select = document.createElement("select");
  select.className = selectOptions.className ?? "rookieui-shell__select";
  select.id = id;

  options.forEach((option) => {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label;
    if (option.value === selectedValue) {
      element.selected = true;
    }
    select.appendChild(element);
  });

  return select;
}

export function createRangeInput(id, value = "", options = {}) {
  const input = createInput("range", id, value, {
    className: "rookieui-shell__slider",
    min: options.min,
    max: options.max,
    step: options.step,
  });
  const syncVisual = () => {
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const valueNumber = Number(input.value || min);
    const ratio = max > min ? ((valueNumber - min) / (max - min)) * 100 : 0;
    // IMPORTANT: keep slider progress explicit; Chromium accent-color alone cannot recreate the A1111 white-track and blue-progress look.
    input.style.setProperty("--rookieui-slider-progress", `${Math.min(100, Math.max(0, ratio))}%`);
  };
  input.__syncSliderVisual = syncVisual;
  input.addEventListener("input", syncVisual);
  input.addEventListener("change", syncVisual);
  syncVisual();
  return input;
}

export function bindSliderPair(numberInput, rangeInput) {
  const syncFromNumber = () => {
    if (numberInput.value !== "") {
      rangeInput.value = numberInput.value;
    }
    rangeInput.disabled = numberInput.disabled;
    rangeInput.__syncSliderVisual?.();
  };
  const syncFromRange = () => {
    numberInput.value = rangeInput.value;
    rangeInput.__syncSliderVisual?.();
  };
  numberInput.addEventListener("input", syncFromNumber);
  rangeInput.addEventListener("input", () => {
    syncFromRange();
    syncFromNumber();
  });
  numberInput.__syncBinding = syncFromNumber;
  rangeInput.__syncBinding = syncFromNumber;
  syncFromNumber();
}

export function createSliderField(parent, labelText, numberInput, rangeInput, id = "") {
  const field = document.createElement("div");
  field.className = "rookieui-shell__slider-field";
  if (id) {
    field.id = id;
  }
  const header = document.createElement("div");
  header.className = "rookieui-shell__slider-field-header";
  field.appendChild(header);
  const label = document.createElement("span");
  label.className = "rookieui-shell__field-label";
  label.textContent = labelText;
  header.appendChild(label);
  header.appendChild(numberInput);
  field.appendChild(rangeInput);
  parent.appendChild(field);
  return field;
}

export function generateDeterministicSeed() {
  const high = Math.floor(Math.random() * 0x100000000);
  const low = Math.floor(Math.random() * 0x100000000);
  return Number((BigInt(high) << 32n) | BigInt(low));
}
