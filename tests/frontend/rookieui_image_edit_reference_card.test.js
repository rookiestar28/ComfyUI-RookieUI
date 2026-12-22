import { describe, expect, test, vi } from "vitest";

import { appendImageEditReferenceCard } from "../../web/sidebar_tabs/img2img/rookieui_image_edit_reference_card.js";

// Plain stand-ins for the pane's builders; the card only needs what they return.
function buildSlot() {
  const grid = document.createElement("div");
  document.body.replaceChildren(grid);
  const append = (parent, tag, className, text, id = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    if (id) node.id = id;
    parent.appendChild(node);
    return node;
  };
  const input = (type, id) => Object.assign(document.createElement("input"), { type, id });
  const assetInput = input("text", "asset");
  const dataInput = input("hidden", "data");
  const slot = appendImageEditReferenceCard({
    slotNumber: 2,
    assetInput,
    dataInput,
    grid,
    lifecycle: { listen: (node, type, handler) => node.addEventListener(type, handler) },
    createField: () => {},
    createInput: input,
    createActionButton: (id, text) => Object.assign(document.createElement("button"), { id, textContent: text, type: "button" }),
    appendTextElement: append,
    syncBoundControls: (controls) => controls.forEach((control) => control.__syncBinding?.()),
    statusNode: document.createElement("p"),
    readFile: vi.fn(),
    emitDebugWarning: vi.fn(),
    onMakePrimary: vi.fn(),
  });
  const clear = slot.card.querySelector("#rookieui-img2img-reference-clear-2");
  return { slot, assetInput, dataInput, clear };
}

describe("image edit reference card", () => {
  test("Clear is enabled only while the slot is filled", () => {
    const { slot, assetInput, dataInput, clear } = buildSlot();
    expect(clear.disabled).toBe(true);

    assetInput.value = "mug.png";
    assetInput.dispatchEvent(new Event("input"));
    expect(clear.disabled).toBe(false);

    clear.click();
    expect(assetInput.value).toBe("");
    expect(clear.disabled).toBe(true);

    // Restored and transferred values arrive without an event.
    dataInput.value = "data:image/png;base64,AAAA";
    slot.updateStatus();
    expect(clear.disabled).toBe(false);

    dataInput.value = "";
    dataInput.__syncBinding();
    expect(clear.disabled).toBe(true);
  });

  test("the asset field keeps its name without a visible label and says it is optional", () => {
    const { assetInput } = buildSlot();
    expect(assetInput.getAttribute("aria-label")).toBe("Reference 2 Asset");
    expect(assetInput.placeholder).toBe("optional");
  });

  test("the status stands above the two keys", () => {
    const { slot } = buildSlot();
    const actions = slot.card.querySelector(".rookieui-shell__reference-actions");
    expect(slot.statusNode.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
