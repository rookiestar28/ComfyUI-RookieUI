// Arranges what the shell and the generation panes built: tab keys, prompt cards, status view, parameter rows and
// dividers, fold cards, Input Assets and the preview card. Ids, values and handlers stay on their nodes; only the
// place and the dress of the nodes change.

// The words formatGenerationProgress puts at the start of the status text, e.g. "in progress (42%)".
// Anchored: a detail in brackets later in the text must not draw a bar.
const QUEUE_WORDS = /^([a-z]+(?: [a-z]+)?)(?: \((\d{1,3})%\))?$/;
const TRAILING_DETAIL = /^(.*\S) \(([^()]*)\)$/;

// Sentences that end in a prompt id; the words before it become the chip.
const WITH_PROMPT_ID = [
  { pattern: /^Queued prompt (\S+)$/, chip: "Queued", tone: "neutral" },
  { pattern: /^Generation finished; syncing output: (\S+)$/, chip: "Generation finished", tone: "info", note: "syncing output" },
  { pattern: /^Completed: (\S+)$/, chip: "Completed", tone: "ok" },
  { pattern: /^Generation failed: (\S+)$/, chip: "Generation failed", tone: "danger" },
  { pattern: /^Generation cancelled: (\S+)$/, chip: "Generation cancelled", tone: "neutral" },
  { pattern: /^Runtime sync timed out: (\S+)$/, chip: "Runtime sync timed out", tone: "warn" },
];

// Tone -> the chip's data-status, whose colours the controls sheet defines.
const CHIP_STATUS = { neutral: "pending", info: "in_progress", ok: "completed", warn: "warning", danger: "failed" };

/**
 * The parts of a status sentence. `chip` is empty for a sentence the boards do not draw; it then stays as text.
 * A detail in brackets and every part after " | " become notes, so that no word is lost.
 */
export function describeStatus(text) {
  const sentence = String(text ?? "").trim();
  const [head, ...suffixes] = sentence.split(" | ");
  let main = head.trim();
  let detail = "";
  if (!QUEUE_WORDS.test(main)) {
    [, main, detail] = TRAILING_DETAIL.exec(main) ?? [null, main, ""];
  }
  const notes = [detail, ...suffixes].filter(Boolean);
  if (main === "Idle") return { chip: "Idle", tone: "idle", notes };
  const queue = QUEUE_WORDS.exec(main);
  if (queue) {
    const [, word, percent] = queue;
    return {
      chip: word,
      tone: word === "pending" ? "neutral" : "info",
      percent: percent === undefined ? undefined : Number(percent),
      notes,
    };
  }
  for (const { pattern, chip, tone, note } of WITH_PROMPT_ID) {
    const match = pattern.exec(main);
    if (match) return { chip, tone, promptId: match[1], notes: [note, ...notes].filter(Boolean) };
  }
  return { chip: "", text: sentence };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function divider() {
  const node = element("div", "rookieui-shell__divider");
  node.setAttribute("aria-hidden", "true");
  return node;
}

/**
 * Draws the status sentence as on the boards, beside the node that holds it.
 * IMPORTANT: the node keeps its text, which many places write and screen readers announce. It is only clipped
 * while the view shows every word; for other sentences it stays visible and the view stays empty.
 * `describe` reads the sentence: a pane with sentences of its own passes its table.
 */
export function createStatusView(statusNode, describe = describeStatus) {
  const view = element("div", "rookieui-shell__status-view");
  view.setAttribute("aria-hidden", "true");
  statusNode.after(view);
  const render = () => {
    const status = describe(statusNode.textContent);
    statusNode.classList.toggle("rookieui-shell__status--drawn", Boolean(status.chip));
    view.replaceChildren();
    if (!status.chip) return;
    const row = element("div", "rookieui-shell__status-row");
    const chip = element("span", "rookieui-shell__chip", status.chip);
    if (CHIP_STATUS[status.tone]) chip.dataset.status = CHIP_STATUS[status.tone];
    row.appendChild(chip);
    view.appendChild(row);
    if (status.percent !== undefined) {
      row.appendChild(element("span", "rookieui-shell__status-percent", `${status.percent}%`));
      const bar = element("progress", "rookieui-shell__progress");
      bar.max = 100;
      bar.value = status.percent;
      view.appendChild(bar);
    }
    if (status.promptId) {
      const plate = element("div", "rookieui-shell__plate");
      plate.append(
        element("p", "rookieui-shell__status-caption", "Prompt ID"),
        element("p", "rookieui-shell__status-id", status.promptId),
      );
      view.appendChild(plate);
    }
    status.notes.forEach((note) => view.appendChild(element("p", "rookieui-shell__status-caption", note)));
  };
  const observer = new MutationObserver(render);
  observer.observe(statusNode, { childList: true, characterData: true, subtree: true });
  render();
  return { element: view, destroy: () => observer.disconnect() };
}

/** A titled card; the caller fills it. */
export function createCard(parent, title) {
  const card = element("div", "rookieui-shell__section rookieui-shell__card");
  card.appendChild(element("h3", "rookieui-shell__card-title", title));
  parent.appendChild(card);
  return card;
}

/**
 * Arrow-key pattern for a tab list or a radio group: Left and Right move and wrap, Home and End jump. A radio group
 * also moves with Up and Down, as the select it stands for did. Selection follows focus through the list's own
 * click handler.
 * IMPORTANT: inactive tabs may keep tabIndex = -1 only while their list has this handler; without it they cannot
 * be reached from the keyboard at all.
 */
export function installTabKeys(
  tabList,
  listen = (node, type, handler) => node.addEventListener(type, handler),
  role = "tab",
) {
  listen(tabList, "keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const tabs = Array.from(tabList.querySelectorAll(`[role="${role}"]`)).filter((tab) => !tab.hidden && !tab.disabled);
    const at = tabs.indexOf(event.target);
    if (at < 0) return;
    const moves = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 };
    if (role === "radio") Object.assign(moves, { ArrowUp: at - 1, ArrowDown: at + 1 });
    const to = moves[event.key];
    if (to === undefined) return;
    // The host binds arrow keys on its canvas; a handled key stops here.
    event.preventDefault();
    event.stopPropagation();
    const next = tabs[(to + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
}

/** Each prompt field and its Workbench share a card; the Workbench stays the field's next sibling. */
function makePromptCards(stack) {
  stack?.querySelectorAll(":scope > .rookieui-shell__prompt-field").forEach((field) => {
    const next = field.nextElementSibling;
    const card = createCard(stack, field.querySelector("textarea").getAttribute("aria-label"));
    field.before(card);
    card.append(field);
    if (next?.classList.contains("rookieui-shell__prompt-workbench")) card.append(next);
  });
}

/** Marks a parameter grid as rows of label, control, number. */
function makeRows(grid) {
  grid.classList.add("rookieui-shell__rows");
  // In a row the number follows its slider, so that Tab goes the way the eye does.
  grid.querySelectorAll(":scope > .rookieui-shell__slider-field").forEach((field) => {
    const number = field.querySelector(":scope > .rookieui-shell__slider-field-header > input");
    if (number) field.append(number);
  });
}

/** A divider shows only with a visible row on both sides of it and no other divider between. */
export function syncDividers(grid) {
  const shown = new Set();
  let rowsSince = false;
  let pending = null;
  for (const child of grid.children) {
    if (child.classList.contains("rookieui-shell__divider")) {
      if (rowsSince) pending = child;
      rowsSince = false;
    } else if (!child.hidden) {
      if (pending) shown.add(pending);
      pending = null;
      rowsSince = true;
    }
  }
  // IMPORTANT: write only changes; the observer that calls this watches the same attribute and would not stop.
  grid.querySelectorAll(":scope > .rookieui-shell__divider").forEach((node) => {
    if (node.hidden === shown.has(node)) node.hidden = !shown.has(node);
  });
}

/** Chevron, title, summary, switch. Returns the summary node. */
function dressFold(section) {
  const header = section.querySelector(":scope > summary > .rookieui-shell__hires-header");
  if (!header) return null;
  section.classList.add("rookieui-shell__fold");
  const summary = element("span", "rookieui-shell__fold-summary");
  header.prepend(header.querySelector(":scope > .rookieui-shell__hires-caret"));
  header.querySelector(":scope > .rookieui-shell__section-title, :scope > .rookieui-shell__hires-title").after(summary);
  const toggle = header.querySelector(":scope > .rookieui-shell__hires-toggle");
  if (toggle) header.append(toggle);
  return summary;
}

/** Keeps a fold summary in step with its values: typed, restored, applied or built later. */
function followValues(section, read, boundControls, disposers) {
  const summary = dressFold(section);
  if (!summary) return;
  const render = () => {
    const text = read();
    // Compared first: writing the same text would wake the observer for ever.
    if (summary.textContent !== text) summary.textContent = text;
  };
  const observer = new MutationObserver(render);
  observer.observe(section, { childList: true, characterData: true, subtree: true });
  section.addEventListener("input", render);
  section.addEventListener("change", render);
  disposers.push(() => {
    observer.disconnect();
    section.removeEventListener("input", render);
    section.removeEventListener("change", render);
  });
  // Restores and presets set values without events; syncBoundControls calls this hook afterwards.
  boundControls.filter(Boolean).forEach((control) => {
    const prior = control.__syncBinding;
    control.__syncBinding = () => {
      prior?.();
      render();
    };
  });
  render();
}

function unitCount(section) {
  const count = section.querySelectorAll(':scope > div > [role="tablist"] > [role="tab"]').length;
  return count === 1 ? "1 unit" : `${count} units`;
}

/** Input Assets in the order of the board; the rows the board does not draw keep their places of the deviation list. */
function orderInputAssets(form) {
  const source = form.querySelector("#rookieui-img2img-image-dropzone");
  if (!source) return;
  const section = source.closest(".rookieui-shell__section--soft");
  const row = (selector) => {
    const grid = element("div", "rookieui-shell__grid rookieui-shell__rows");
    const field = form.querySelector(selector)?.closest(".rookieui-shell__field");
    if (field) grid.appendChild(field);
    return grid;
  };
  section.querySelector(":scope > .rookieui-shell__section-title").after(
    ...[
      source,
      row("#rookieui-image-asset"),
      form.querySelector("#rookieui-img2img-mode-note"),
      form.querySelector("#rookieui-img2img-batch-pane"),
      divider(),
      form.querySelector("#rookieui-img2img-mask-editor"),
      row("#rookieui-mask-asset"),
      form.querySelector("#rookieui-img2img-mask-dropzone"),
    ].filter(Boolean),
  );
}

/** Mask Canvas: tools, canvas, sliders, actions; in a slider row the slider comes before its number. */
function orderMaskCanvas(editor) {
  if (!editor) return;
  const viewport = editor.querySelector(":scope > .rookieui-shell__mask-editor-viewport");
  if (viewport) editor.querySelector(":scope > .rookieui-shell__mask-editor-toolbar")?.after(viewport);
  editor.querySelectorAll(".rookieui-shell__mask-editor-control").forEach((row) => {
    const name = row.querySelector("span").textContent;
    const number = row.querySelector('input[type="number"]');
    // A label names its first control only; without these the number would lose its name.
    row.querySelectorAll("input").forEach((input) => input.setAttribute("aria-label", name));
    row.append(number);
  });
  const find = (suffix) => editor.querySelector(`#${editor.id}-${suffix}`);
  // The nudge keys after the four selection keys; Apply Mask on its own row, the last of the card.
  const clearSelection = find("clear-selection");
  if (clearSelection) find("nudge-left")?.before(clearSelection);
  const apply = find("apply");
  if (apply) {
    const applyRow = element("div", "rookieui-shell__mask-editor-actions rookieui-shell__mask-editor-actions--apply");
    const keys = editor.querySelector(":scope > .rookieui-shell__mask-editor-actions--advanced");
    (keys ?? apply.parentElement).after(applyRow);
    applyRow.appendChild(apply);
  }
}

/** Title and "Main reference" in one row. */
function dressReferenceCards(section) {
  section.querySelectorAll('[id^="rookieui-img2img-reference-card-"]').forEach((card) => {
    const title = card.querySelector(":scope > .rookieui-shell__section-title");
    const radio = card.querySelector('input[name="rookieui-img2img-main-reference"]');
    if (!title || !radio) return;
    const head = element("div", "rookieui-shell__reference-head");
    title.before(head);
    head.append(title, radio.parentElement);
    radio.parentElement.className = "rookieui-shell__reference-main";
    radio.classList.add("rookieui-shell__checkbox");
  });
}

/** Keys that show and set the options of a select. The select stays in the DOM as the source of truth. */
function keysOverSelect(select, listen) {
  const field = select.closest(".rookieui-shell__field");
  const name = field.querySelector(".rookieui-shell__field-label").textContent;
  // A label would hand a click on its text to the first key, so the box is not one; the group carries the name.
  const box = element("div", field.className);
  box.append(...field.childNodes);
  field.replaceWith(box);
  select.setAttribute("aria-hidden", "true");
  select.classList.add("rookieui-shell__select--under-keys");
  select.tabIndex = -1;
  const keys = element("div", "rookieui-shell__select-keys");
  keys.setAttribute("role", "radiogroup");
  keys.setAttribute("aria-label", name);
  const buttons = Array.from(select.options, (option) => {
    const key = element("button", "rookieui-shell__subtab rookieui-shell__select-key", option.textContent);
    key.type = "button";
    key.setAttribute("role", "radio");
    listen(key, "click", () => {
      if (select.value === option.value) return;
      select.value = option.value;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    keys.appendChild(key);
    return [key, option.value];
  });
  box.appendChild(keys);
  const render = () => buttons.forEach(([key, value]) => {
    const on = select.value === value;
    key.setAttribute("aria-checked", String(on));
    key.classList.toggle("is-active", on);
    key.tabIndex = on ? 0 : -1;
  });
  listen(select, "change", render);
  // Restores and promotions set the value without an event.
  const prior = select.__syncBinding;
  select.__syncBinding = () => {
    prior?.();
    render();
  };
  render();
  installTabKeys(keys, listen, "radio");
}

/** The one call of a generation pane. Run it before the stored state is restored and before feature support starts. */
export function arrangeGenerationPane(form, surface) {
  const disposers = [];
  const img2img = surface === "img2img";
  const prefix = img2img ? "rookieui-img2img-" : "rookieui-";
  const find = (selector) => form.querySelector(selector);
  const listen = (node, type, handler) => {
    node.addEventListener(type, handler);
    disposers.push(() => node.removeEventListener(type, handler));
  };

  makePromptCards(find(".rookieui-shell__prompt-band > .rookieui-shell__prompt-stack"));
  const status = find(`#rookieui-${surface}-status`);
  if (status) {
    status.before(divider());
    disposers.push(createStatusView(status).destroy);
  }

  const generation = find(`#rookieui-${surface}-generation-section`);
  const hires = find(img2img ? "#rookieui-img2img-hires-controls" : "#rookieui-advanced-controls");
  const adetailer = find(`#rookieui-${surface}-adetailer-section`);
  const controlnet = find(`#rookieui-${surface}-controlnet-section`);
  const xyz = find(`#rookieui-${surface}-xyz-plot-section`);
  const grid = generation?.querySelector(":scope > .rookieui-shell__grid");

  if (grid) {
    const hiresGrid = hires?.querySelector(":scope > .rookieui-shell__grid");
    [grid, hiresGrid].filter(Boolean).forEach(makeRows);
    // Grow Mask belongs to the mask group on this board.
    const growMask = find("#rookieui-img2img-grow-mask-field");
    if (growMask) find("#rookieui-img2img-mask-blur-field")?.after(growMask);
    const after = img2img ? ["seed", "inpaint-padding"] : ["cfg-scale", "height", "clip-skip"];
    after.forEach((name) => find(`#${prefix}${name}-field`)?.after(divider()));
    const observer = new MutationObserver(() => syncDividers(grid));
    observer.observe(grid, { attributes: true, attributeFilter: ["hidden"], subtree: true });
    disposers.push(() => observer.disconnect());
    syncDividers(grid);
  }

  const seedExtra = find(`#${prefix}seed-field .rookieui-shell__seed-extra`);
  const extraInput = seedExtra?.querySelector("input");
  if (extraInput) {
    // "Extra" and then its switch, as drawn.
    seedExtra.append(extraInput);
    extraInput.classList.add("rookieui-shell__switch");
  }

  generation?.after(...[hires, adetailer, controlnet].filter(Boolean));
  if (hires) {
    const scale = find(`#${prefix}hires-scale`);
    const method = find(`#${prefix}hires-upscale-method`);
    const read = () => [scale?.value && `${Number(scale.value)}x`, method?.selectedOptions[0]?.textContent]
      .filter(Boolean)
      .join(" · ");
    followValues(hires, read, [scale, method], disposers);
  }
  [adetailer, controlnet].filter(Boolean).forEach((section) => {
    const tabs = section.querySelector(".rookieui-shell__controlnet-tabs");
    if (tabs) {
      tabs.setAttribute("role", "tablist");
      tabs.setAttribute("aria-label", "ControlNet units");
    }
    followValues(section, () => unitCount(section), [], disposers);
  });
  if (xyz) {
    const session = xyz.querySelector(`#rookieui-${surface}-xyz-plot-session-status`);
    const read = () => {
      const word = (session?.textContent ?? "").replace(/^Status:\s*/, "");
      return word.charAt(0).toUpperCase() + word.slice(1);
    };
    followValues(xyz, read, [], disposers);
  }

  if (img2img) {
    orderInputAssets(form);
    orderMaskCanvas(find("#rookieui-img2img-mask-editor"));
    // IMPORTANT: the fullscreen viewer has wrapped the box in its surface, which also holds the overlay keys. Move
    // the surface; moving the box alone leaves the fullscreen key behind.
    const preview = find("#rookieui-img2img-preview")?.closest(".rookieui-shell__preview-surface");
    if (preview) {
      const assets = preview.parentElement;
      const actions = assets.querySelector(":scope > .rookieui-shell__preview-toolbar");
      createCard(assets.parentElement, "Preview").append(...[preview, actions].filter(Boolean));
    }
    // Three reference cards do not fit the media column.
    const references = find("#rookieui-img2img-reference-section");
    if (references) {
      generation?.closest(".rookieui-shell__workspace-grid")?.after(references);
      dressReferenceCards(references);
      const qwen = references.querySelector("#rookieui-img2img-qwen21-controls");
      if (qwen) {
        qwen.before(divider());
        qwen.querySelectorAll("#rookieui-img2img-edit-task, #rookieui-img2img-output-size-mode")
          .forEach((select) => keysOverSelect(select, listen));
      }
    }
  }

  form
    .querySelectorAll(
      `#rookieui-${surface}-generation-mode-tabs, #rookieui-${surface}-controlnet-section .rookieui-shell__controlnet-tabs, `
        + `#rookieui-${surface}-adetailer-tabs`,
    )
    .forEach((list) => installTabKeys(list, listen));

  return { destroy: () => disposers.splice(0).reverse().forEach((dispose) => dispose()) };
}
