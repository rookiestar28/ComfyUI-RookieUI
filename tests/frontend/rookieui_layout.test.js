import { describe, expect, test, vi } from "vitest";

import {
  arrangeGenerationPane,
  createStatusView,
  describeStatus,
  installTabKeys,
  syncDividers,
} from "../../web/rookieui_layout.js";
import { createPreviewFullscreenViewer } from "../../web/rookieui_preview_fullscreen.js";

// MutationObserver reports in a microtask.
const settle = () => Promise.resolve();

const UUID = "b0c23f91-db1b-44b4-99e6-b62e7c3c0e53";

// One sentence per row of the plan's table, with a detail and a suffix among them.
const SENTENCES = [
  ["Idle", { chip: "Idle", tone: "idle" }],
  ["pending", { chip: "pending", tone: "neutral" }],
  ["in progress (42%)", { chip: "in progress", tone: "info", percent: 42 }],
  [
    "in progress (58%) | Live preview frames unavailable (host preview may be disabled).",
    { chip: "in progress", tone: "info", percent: 58 },
  ],
  [`Queued prompt ${UUID}`, { chip: "Queued", tone: "neutral", promptId: UUID }],
  [`Queued prompt ${UUID} | Model fallback used`, { chip: "Queued", tone: "neutral", promptId: UUID }],
  [`Generation finished; syncing output: ${UUID}`, { chip: "Generation finished", tone: "info", promptId: UUID }],
  [`Completed: ${UUID}`, { chip: "Completed", tone: "ok", promptId: UUID }],
  [`Completed: ${UUID} (no image output found)`, { chip: "Completed", tone: "ok", promptId: UUID }],
  [`Completed: ${UUID} (final image unavailable; showing live preview)`, { chip: "Completed", tone: "ok", promptId: UUID }],
  [`Generation failed: ${UUID}`, { chip: "Generation failed", tone: "danger", promptId: UUID }],
  [`Generation cancelled: ${UUID}`, { chip: "Generation cancelled", tone: "neutral", promptId: UUID }],
  [`Runtime sync timed out: ${UUID}`, { chip: "Runtime sync timed out", tone: "warn", promptId: UUID }],
];

const words = (text) => text.toLowerCase().split(/[\s;:|()]+/).filter(Boolean);

function statusNode(text) {
  const node = document.createElement("p");
  node.textContent = text;
  document.body.replaceChildren(node);
  return node;
}

describe("status sentence", () => {
  test.each(SENTENCES)("splits %s", (sentence, parts) => {
    expect(describeStatus(sentence)).toMatchObject(parts);
  });

  test("leaves every other sentence as text", () => {
    for (const sentence of ["Waiting for queue sync...", "Cleared prompt fields", "Request failed (network) | retry"]) {
      expect(describeStatus(sentence)).toEqual({ chip: "", text: sentence });
    }
    expect(describeStatus("Failed: upscale (50%) not reached").percent).toBeUndefined();
  });

  test.each(SENTENCES)("shows every word of %s", (sentence) => {
    const node = statusNode(sentence);
    const { element } = createStatusView(node);
    const shown = element.textContent.toLowerCase();
    for (const word of words(sentence)) expect(shown).toContain(word);
    expect(node.classList.contains("rookieui-shell__status--drawn")).toBe(true);
    expect(element.getAttribute("aria-hidden")).toBe("true");
    expect(node.textContent).toBe(sentence);
  });

  test("a later sentence clears the bar and the plate", async () => {
    const node = statusNode("in progress (42%)");
    const view = createStatusView(node);
    expect(view.element.querySelector("progress").value).toBe(42);

    node.textContent = `Completed: ${UUID}`;
    await settle();
    expect(view.element.querySelector("progress")).toBeNull();
    expect(view.element.querySelector(".rookieui-shell__plate")).not.toBeNull();

    node.textContent = "Cleared prompt fields";
    await settle();
    expect(view.element.childElementCount).toBe(0);
    expect(node.classList.contains("rookieui-shell__status--drawn")).toBe(false);

    view.destroy();
    node.textContent = "Idle";
    await settle();
    expect(view.element.childElementCount).toBe(0);
  });
});

describe("dividers", () => {
  // "d" is a divider, "r" a visible row, "h" a hidden row.
  test.each([
    ["rdr", "d"],
    ["drdrd", "-d-"],
    ["rdhdr", "d-"],
    ["rdh", "-"],
    ["hdr", "-"],
  ])("shows in %s", (shape, expected) => {
    const grid = document.createElement("div");
    grid.innerHTML = [...shape]
      .map((kind) => (kind === "d" ? '<div class="rookieui-shell__divider"></div>' : `<div ${kind === "h" ? "hidden" : ""}></div>`))
      .join("");
    syncDividers(grid);
    const shown = [...grid.querySelectorAll(".rookieui-shell__divider")].map((node) => (node.hidden ? "-" : "d"));
    expect(shown.join("")).toBe(expected);
  });
});

function sliderField(id) {
  return `<div class="rookieui-shell__slider-field" id="${id}"><div class="rookieui-shell__slider-field-header">`
    + `<span>${id}</span><input type="number"></div><input type="range"></div>`;
}

function foldSection(id, title, extra = "") {
  return `<details class="rookieui-shell__section" id="${id}"><summary><div class="rookieui-shell__hires-header">`
    + `<label class="rookieui-shell__hires-toggle"><input type="checkbox"></label>`
    + `<span class="rookieui-shell__section-title">${title}</span><span class="rookieui-shell__hires-caret"></span>`
    + `</div></summary>${extra}</details>`;
}

function txt2imgForm() {
  const form = document.createElement("form");
  form.innerHTML = `
    <div class="rookieui-shell__prompt-band">
      <div class="rookieui-shell__prompt-stack">
        <label class="rookieui-shell__prompt-field"><textarea aria-label="Prompt"></textarea></label>
        <div class="rookieui-shell__prompt-workbench"></div>
        <label class="rookieui-shell__prompt-field"><textarea aria-label="Negative Prompt"></textarea></label>
        <div class="rookieui-shell__prompt-workbench"></div>
      </div>
      <div><p id="rookieui-txt2img-status">Idle</p></div>
    </div>
    <div class="rookieui-shell__workspace-grid">
      <div id="left">
        <section id="rookieui-txt2img-generation-section">
          <div class="rookieui-shell__grid">
            ${sliderField("rookieui-cfg-scale-field")}
            ${sliderField("rookieui-height-field")}
            <div class="rookieui-shell__field" id="rookieui-seed-field">
              <label class="rookieui-shell__seed-extra"><input type="checkbox"><span>Extra</span></label>
            </div>
          </div>
          ${foldSection("rookieui-advanced-controls", "Hires. fix", `
            <div class="rookieui-shell__grid">
              <input id="rookieui-hires-scale" type="number" value="1.5">
              <select><option>Not the method</option></select>
              <select id="rookieui-hires-upscale-method"><option>Bislerp</option><option>Latent</option></select>
            </div>`)}
          ${foldSection("rookieui-txt2img-adetailer-section", "ADetailer", `
            <div><div role="tablist" id="rookieui-txt2img-adetailer-tabs">
              <button type="button" role="tab">1</button><button type="button" role="tab">2</button>
            </div></div>`)}
        </section>
      </div>
    </div>`;
  document.body.replaceChildren(form);
  return form;
}

describe("generation pane", () => {
  test("builds the cards, rows, dividers and fold cards", () => {
    const form = txt2imgForm();
    arrangeGenerationPane(form, "txt2img");

    const cards = [...form.querySelectorAll(".rookieui-shell__card")];
    expect(cards.map((card) => card.querySelector("h3").textContent)).toEqual(["Prompt", "Negative Prompt"]);
    expect(cards[0].querySelector(".rookieui-shell__prompt-field").nextElementSibling.className)
      .toBe("rookieui-shell__prompt-workbench");

    const row = form.querySelector("#rookieui-cfg-scale-field");
    expect([...row.querySelectorAll("input")].map((input) => input.type)).toEqual(["range", "number"]);
    expect(form.querySelector(".rookieui-shell__seed-extra").lastElementChild.classList)
      .toContain("rookieui-shell__switch");

    const left = form.querySelector("#left");
    expect([...left.children].map((child) => child.id)).toEqual([
      "rookieui-txt2img-generation-section",
      "rookieui-advanced-controls",
      "rookieui-txt2img-adetailer-section",
    ]);

    const header = form.querySelector("#rookieui-advanced-controls .rookieui-shell__hires-header");
    expect([...header.children].map((child) => child.className)).toEqual([
      "rookieui-shell__hires-caret",
      "rookieui-shell__section-title",
      "rookieui-shell__fold-summary",
      "rookieui-shell__hires-toggle",
    ]);
    expect(header.querySelector(".rookieui-shell__fold-summary").textContent).toBe("1.5x · Bislerp");
    expect(form.querySelector("#rookieui-txt2img-adetailer-section .rookieui-shell__fold-summary").textContent)
      .toBe("2 units");
  });

  test("summaries follow typed values and values set without an event", () => {
    const form = txt2imgForm();
    const scale = form.querySelector("#rookieui-hires-scale");
    const prior = vi.fn();
    scale.__syncBinding = prior;
    arrangeGenerationPane(form, "txt2img");
    const summary = form.querySelector("#rookieui-advanced-controls .rookieui-shell__fold-summary");

    scale.value = "2";
    scale.dispatchEvent(new Event("input", { bubbles: true }));
    expect(summary.textContent).toBe("2x · Bislerp");

    const method = form.querySelector("#rookieui-hires-upscale-method");
    method.value = "Latent";
    method.__syncBinding();
    expect(summary.textContent).toBe("2x · Latent");

    scale.value = "3";
    scale.__syncBinding();
    expect(summary.textContent).toBe("3x · Latent");
    expect(prior).toHaveBeenCalledTimes(1);
  });

  test("dividers follow rows that hide", async () => {
    const form = txt2imgForm();
    const controller = arrangeGenerationPane(form, "txt2img");
    const dividers = () => [...form.querySelectorAll(".rookieui-shell__grid > .rookieui-shell__divider")]
      .map((node) => !node.hidden);
    expect(dividers()).toEqual([true, true]);

    form.querySelector("#rookieui-seed-field").hidden = true;
    await settle();
    expect(dividers()).toEqual([true, false]);

    controller.destroy();
    form.querySelector("#rookieui-seed-field").hidden = false;
    await settle();
    expect(dividers()).toEqual([true, false]);
  });
});

function referenceForm() {
  const form = document.createElement("form");
  form.innerHTML = `
    <section id="rookieui-img2img-reference-section">
      <h4 class="rookieui-shell__section-title">Image Edit References</h4>
      <div class="rookieui-shell__grid">
        <div id="rookieui-img2img-reference-card-1">
          <h5 class="rookieui-shell__section-title">Reference 1</h5>
          <label class="rookieui-shell__status">
            <input type="radio" name="rookieui-img2img-main-reference" checked> Main reference</label>
        </div>
      </div>
      <div id="rookieui-img2img-qwen21-controls">
        <div class="rookieui-shell__grid">
          <label class="rookieui-shell__field"><span class="rookieui-shell__field-label">Task</span>
            <select id="rookieui-img2img-edit-task">
              <option value="image_edit">Image edit</option>
              <option value="background_removal">Background removal</option>
            </select></label>
        </div>
      </div>
    </section>`;
  document.body.replaceChildren(form);
  return form;
}

describe("image edit references", () => {
  test("a card's title and its main radio share a row", () => {
    const form = referenceForm();
    arrangeGenerationPane(form, "img2img");
    const head = form.querySelector("#rookieui-img2img-reference-card-1 > .rookieui-shell__reference-head");
    expect([...head.children].map((child) => child.tagName)).toEqual(["H5", "LABEL"]);
    expect(head.querySelector("input").classList).toContain("rookieui-shell__checkbox");
  });

  test("keys show and set the select, which stays the source of truth", () => {
    const form = referenceForm();
    const select = form.querySelector("#rookieui-img2img-edit-task");
    const changed = vi.fn();
    select.addEventListener("change", changed);
    arrangeGenerationPane(form, "img2img");

    const keys = [...form.querySelectorAll('[role="radio"]')];
    const checked = () => keys.map((key) => key.getAttribute("aria-checked"));
    expect(keys.map((key) => key.textContent)).toEqual(["Image edit", "Background removal"]);
    expect(checked()).toEqual(["true", "false"]);
    // The group carries the name; the clipped select is not read a second time.
    expect(form.querySelector('[role="radiogroup"]').getAttribute("aria-label")).toBe("Task");
    expect(select.getAttribute("aria-hidden")).toBe("true");
    expect(select.closest("label")).toBeNull();

    keys[1].click();
    expect(select.value).toBe("background_removal");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(checked()).toEqual(["false", "true"]);

    select.value = "image_edit";
    select.__syncBinding();
    expect(checked()).toEqual(["true", "false"]);

    keys[0].focus();
    press(keys[0], "ArrowRight");
    expect(select.value).toBe("background_removal");
    expect(document.activeElement).toBe(keys[1]);
    press(keys[1], "ArrowUp");
    expect(select.value).toBe("image_edit");
    press(keys[0], "ArrowDown");
    expect(select.value).toBe("background_removal");
  });
});

// The pane's own preview, wrapped by the real fullscreen viewer before the pane is arranged.
function previewForm() {
  const form = document.createElement("form");
  form.innerHTML = `
    <div class="rookieui-shell__workspace-column">
      <section class="rookieui-shell__section rookieui-shell__section--soft">
        <h4 class="rookieui-shell__section-title">Input Assets</h4>
        <div id="rookieui-img2img-image-dropzone"></div>
        <div class="rookieui-shell__preview-box" id="rookieui-img2img-preview"></div>
        <div class="rookieui-shell__preview-toolbar">
          <button type="button" id="rookieui-img2img-preview-queue">Queue History</button>
        </div>
      </section>
    </div>`;
  document.body.replaceChildren(form);
  return form;
}

describe("Img2Img preview", () => {
  test("moves into a card of its own with its surface, fullscreen key and actions", () => {
    const form = previewForm();
    const assets = form.querySelector("section");
    const viewer = createPreviewFullscreenViewer({
      idPrefix: "rookieui-img2img",
      previewBox: form.querySelector("#rookieui-img2img-preview"),
      previewToolbar: assets.querySelector(".rookieui-shell__preview-toolbar"),
      createIconActionButton: (id) => Object.assign(document.createElement("button"), { id, type: "button" }),
    });
    arrangeGenerationPane(form, "img2img");

    const card = assets.nextElementSibling;
    expect(card.querySelector("h3").textContent).toBe("Preview");
    expect(card.contains(viewer.surface)).toBe(true);
    expect(card.contains(viewer.fullscreenButton)).toBe(true);
    expect(card.querySelector("#rookieui-img2img-preview-queue")).not.toBeNull();
    expect(assets.querySelector("#rookieui-img2img-preview")).toBeNull();
    viewer.destroy();
  });
});

function buildTabList(count = 3) {
  const host = document.createElement("div");
  const list = document.createElement("div");
  list.setAttribute("role", "tablist");
  host.appendChild(list);
  const clicked = [];
  const tabs = Array.from({ length: count }, (_, index) => {
    const tab = document.createElement("button");
    tab.setAttribute("role", "tab");
    tab.tabIndex = index ? -1 : 0;
    tab.addEventListener("click", () => clicked.push(index));
    list.appendChild(tab);
    return tab;
  });
  document.body.replaceChildren(host);
  installTabKeys(list);
  return { host, list, tabs, clicked };
}

function press(tab, key, init = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  tab.dispatchEvent(event);
  return event;
}

describe("tab keys", () => {
  test("Right and Left move and wrap, Home and End jump, and focus follows", () => {
    const { tabs, clicked } = buildTabList();
    const steps = [
      [0, "ArrowRight", 1], [1, "ArrowRight", 2], [2, "ArrowRight", 0], [0, "ArrowLeft", 2], [2, "Home", 0],
      [0, "End", 2],
    ];
    for (const [from, key, to] of steps) {
      const event = press(tabs[from], key);
      expect(document.activeElement).toBe(tabs[to]);
      expect(clicked.at(-1)).toBe(to);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  test("skips tabs that are hidden or disabled", () => {
    const { tabs, clicked } = buildTabList(4);
    tabs[1].hidden = true;
    tabs[2].disabled = true;
    press(tabs[0], "ArrowRight");
    expect(clicked).toEqual([3]);
  });

  test("leaves modified and other keys to the browser and the host", () => {
    const { host, tabs, clicked } = buildTabList();
    const outside = vi.fn();
    host.addEventListener("keydown", outside);

    press(tabs[0], "ArrowRight", { altKey: true });
    press(tabs[0], "a");
    press(tabs[0], "ArrowDown");
    expect(clicked).toEqual([]);
    expect(outside).toHaveBeenCalledTimes(3);

    // A handled key does not reach the host.
    press(tabs[0], "ArrowRight");
    expect(outside).toHaveBeenCalledTimes(3);
  });
});
