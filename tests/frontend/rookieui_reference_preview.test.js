import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  appendImageEditReferenceCard,
  createCardPreview,
} from "../../web/sidebar_tabs/img2img/rookieui_image_edit_reference_card.js";
import { syncImageEditReferenceUi } from "../../web/sidebar_tabs/img2img/rookieui_img2img_mode_surface.js";
import { promoteQwen21Reference } from "../../web/sidebar_tabs/img2img/rookieui_qwen21_edit_controls.js";
import {
  createPreviewQueue,
  createReferencePreview,
} from "../../web/sidebar_tabs/img2img/rookieui_reference_preview.js";

const picture = (name) => `data:image/png;base64,${name}`;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let drawn;

beforeEach(() => {
  drawn = [];
  // jsdom draws and decodes nothing: record what would be drawn.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function getContext() {
    const canvas = this;
    return {
      drawImage(image) {
        drawn.push([canvas, image.source, this.imageSmoothingQuality]);
      },
    };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Loads that finish when the test says so. */
function deferredLoader(sizes = {}) {
  const pending = [];
  const calls = [];
  let running = 0;
  let most = 0;
  const loadImage = (source) => new Promise((resolve, reject) => {
    calls.push(source);
    running += 1;
    most = Math.max(most, running);
    const [naturalWidth, naturalHeight] = sizes[source] ?? [4096, 4096];
    pending.push({
      finish: () => {
        running -= 1;
        resolve({ source, naturalWidth, naturalHeight });
      },
      fail: () => {
        running -= 1;
        reject(new Error("broken"));
      },
    });
  });
  const finishNext = async () => {
    pending.shift().finish();
    await settle();
  };
  return { loadImage, finishNext, pending, calls, most: () => most };
}

const instantLoader = () => {
  const calls = [];
  const loadImage = async (source) => {
    calls.push(source);
    return { source, naturalWidth: 640, naturalHeight: 320 };
  };
  return { loadImage, calls };
};

function single(loadImage, { visible = true, queue = createPreviewQueue() } = {}) {
  const state = { value: "", visible };
  const preview = createReferencePreview({
    title: "Reference 2",
    readValue: () => state.value,
    isVisible: () => state.visible,
    queue,
    loadImage,
  });
  document.body.appendChild(preview.frame);
  const canvas = preview.frame.querySelector("canvas");
  const set = async (value) => {
    state.value = value;
    preview.sync();
    await settle();
  };
  return { state, preview, canvas, set };
}

describe("reference preview", () => {
  test("draws a picture once, whole, on a canvas at most twice the frame", async () => {
    const loader = instantLoader();
    const { preview, canvas, set } = single(loader.loadImage);
    Object.defineProperty(preview.frame, "clientWidth", { value: 300 });
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(canvas.getAttribute("role")).toBe("img");
    expect(canvas.getAttribute("aria-label")).toBe("Reference 2");

    await set(picture("a"));
    await set(picture("a"));
    expect(loader.calls).toEqual([picture("a")]);
    expect([canvas.width, canvas.height]).toEqual([600, 300]);
    expect(preview.frame.dataset.filled).toBe("true");
    expect(drawn[0][2]).toBe("high");
  });

  test("replaces the picture and empties the canvas on clear", async () => {
    const loader = instantLoader();
    const { preview, canvas, set } = single(loader.loadImage);
    await set(picture("a"));
    await set(picture("b"));
    expect(drawn.map(([, source]) => source)).toEqual([picture("a"), picture("b")]);

    await set("");
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(preview.frame.dataset.filled).toBeUndefined();
  });

  test.each([
    "mug.png",
    "data:image/svg+xml;base64,AAAA",
    "data:text/html;base64,AAAA",
    "https://example.invalid/picture.png",
    "blob:abc",
  ])("loads nothing for %s", async (value) => {
    const loader = instantLoader();
    const { preview, set } = single(loader.loadImage);
    await set(value);
    expect(loader.calls).toEqual([]);
    expect(preview.frame.dataset.filled).toBeUndefined();
  });

  test("a picture that cannot be decoded leaves the frame empty, and the next one is drawn", async () => {
    const loader = deferredLoader();
    const { preview, set } = single(loader.loadImage);
    await set(picture("broken"));
    loader.pending.shift().fail();
    await settle();
    expect(preview.frame.dataset.filled).toBeUndefined();

    await set(picture("broken"));
    expect(loader.calls).toEqual([picture("broken")]);

    await set(picture("b"));
    await loader.finishNext();
    expect(preview.frame.dataset.filled).toBe("true");
  });

  test("a slower, older picture never replaces a newer one", async () => {
    const loader = deferredLoader();
    const { set } = single(loader.loadImage);
    await set(picture("old"));
    await set(picture("new"));
    await loader.finishNext();
    expect(drawn).toEqual([]);
    await loader.finishNext();
    expect(drawn.map(([, source]) => source)).toEqual([picture("new")]);
  });

  test("previews that share a queue decode one picture at a time", async () => {
    const loader = deferredLoader();
    const queue = createPreviewQueue();
    const cards = Array.from({ length: 10 }, () => single(loader.loadImage, { queue }));
    for (const [index, card] of cards.entries()) await card.set(picture(`p${index}`));
    for (let index = 0; index < 10; index += 1) {
      expect(loader.pending).toHaveLength(1);
      await loader.finishNext();
    }
    expect(loader.most()).toBe(1);
    expect(drawn).toHaveLength(10);
    for (const { preview, canvas } of cards) {
      expect(canvas.width).toBeLessThanOrEqual(640);
      expect(canvas.height).toBeLessThanOrEqual(320);
      preview.destroy();
      expect([canvas.width, canvas.height]).toEqual([0, 0]);
    }
  });

  test("a hidden card draws nothing and draws when it is shown", async () => {
    const loader = instantLoader();
    const { state, preview, set } = single(loader.loadImage, { visible: false });
    await set(picture("a"));
    expect(loader.calls).toEqual([]);

    state.visible = true;
    preview.sync();
    await settle();
    expect(drawn.map(([, source]) => source)).toEqual([picture("a")]);
  });

  test("destroy empties the canvas and drops the pictures that wait", async () => {
    const loader = deferredLoader();
    const queue = createPreviewQueue();
    const first = single(loader.loadImage, { queue });
    const second = single(loader.loadImage, { queue });
    await first.set(picture("a"));
    await second.set(picture("b"));
    first.preview.destroy();
    second.preview.destroy();
    await loader.finishNext();
    expect(loader.calls).toEqual([picture("a")]);
    expect(drawn).toEqual([]);
  });
});

// The paths of the plan's table, through the cards the pane builds.
function buildCards(count) {
  const grid = document.createElement("div");
  document.body.appendChild(grid);
  const disposers = [];
  const lifecycle = {
    listen: (node, type, handler) => node.addEventListener(type, handler),
    own: (resource) => disposers.push(() => resource.destroy()),
  };
  const append = (parent, tag, className, text, id = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    if (id) node.id = id;
    parent.appendChild(node);
    return node;
  };
  const input = (type, id) => Object.assign(document.createElement("input"), { type, id });
  const field = (id) => ({ assetInput: input("text", `asset-${id}`), dataInput: input("hidden", `data-${id}`) });

  const primary = field(1);
  const primaryCard = append(grid, "div", "", "");
  const primaryStatus = append(primaryCard, "p", "", "");
  const primaryPreview = createCardPreview(
    primaryCard, primaryStatus, 1, primary.assetInput, primary.dataInput, lifecycle,
  );
  const slots = [{ slotIndex: 0, card: primaryCard, updateStatus: () => primaryPreview.sync() }];
  const fields = [primary];
  for (let slotNumber = 2; slotNumber <= count; slotNumber += 1) {
    const inputs = field(slotNumber);
    fields.push(inputs);
    slots.push(appendImageEditReferenceCard({
      slotNumber,
      ...inputs,
      grid,
      lifecycle,
      createField: () => {},
      createInput: input,
      createActionButton: (id, text) => Object.assign(document.createElement("button"), { id, textContent: text }),
      appendTextElement: append,
      syncBoundControls: () => {},
      statusNode: document.createElement("p"),
      readFile: vi.fn(),
      emitDebugWarning: vi.fn(),
      onMakePrimary: vi.fn(),
    }));
  }
  const canvases = slots.map((slot) => slot.card.querySelector("canvas"));
  const shown = () => canvases.map((canvas) => {
    const last = drawn.filter(([target]) => target === canvas).pop();
    return canvas.width && last ? last[1] : "";
  });
  return { slots, fields, canvases, shown, dispose: () => disposers.forEach((dispose) => dispose()) };
}

const profile = (referenceLimit, imageEditProfile = true) => ({
  activeProfile: { id: "qwen_image_21_edit" }, imageEditProfile, referenceLimit, normalizedMainSlot: 0,
});

describe("reference previews in the cards", () => {
  beforeEach(() => {
    // The default loader: jsdom has no decode, so give images one that answers with a size.
    vi.stubGlobal("Image", class {
      set src(value) {
        this.source = value;
      }

      async decode() {
        this.naturalWidth = 640;
        this.naturalHeight = 320;
      }
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  test("restore and transfer fill the previews, cards 4 and 10 included", async () => {
    const { slots, fields, shown, dispose, canvases } = buildCards(10);
    // Values written by script, without an event.
    fields.forEach(({ dataInput }, index) => {
      dataInput.value = picture(`r${index + 1}`);
    });
    syncImageEditReferenceUi(profile(10), { referenceSlots: slots });
    await settle();
    expect(shown()).toEqual(fields.map((_, index) => picture(`r${index + 1}`)));

    dispose();
    canvases.forEach((canvas) => expect([canvas.width, canvas.height]).toEqual([0, 0]));
  });

  test("a model without references draws nothing, and a change of profile draws what it shows", async () => {
    const { slots, fields, shown } = buildCards(4);
    fields.forEach(({ dataInput }, index) => {
      dataInput.value = picture(`r${index + 1}`);
    });
    syncImageEditReferenceUi(profile(4, false), { referenceSlots: slots });
    await settle();
    expect(drawn).toEqual([]);

    syncImageEditReferenceUi(profile(3), { referenceSlots: slots });
    await settle();
    expect(shown()).toEqual([picture("r1"), picture("r2"), picture("r3"), ""]);
  });

  test("Main reference on card 3 of 3: each preview follows its value", async () => {
    const { slots, fields, shown } = buildCards(3);
    fields.forEach(({ dataInput }, index) => {
      dataInput.value = picture(`r${index + 1}`);
    });
    slots.forEach((slot) => slot.updateStatus());
    await settle();

    const [primary, ...additional] = fields;
    promoteQwen21Reference({
      selectedIndex: 2,
      elements: { imageAsset: primary.assetInput, imageData: primary.dataInput, mainReferenceIndex: {} },
      additionalControls: additional,
      referenceSlots: slots,
      syncBoundControls: () => {},
      maskCanvasContract: { refreshSourceBinding: () => {} },
      statusNode: {},
      primaryRadio: {},
    });
    await settle();
    expect(shown()).toEqual([picture("r3"), picture("r1"), picture("r2")]);
  });

  test("upload, clear and a typed name keep the preview on the card's value", async () => {
    const { slots, fields, canvases, shown } = buildCards(2);
    const [, second] = fields;
    second.dataInput.value = picture("up");
    slots[1].updateStatus();
    await settle();
    expect(shown()[1]).toBe(picture("up"));

    second.assetInput.value = "mug.png";
    second.assetInput.dispatchEvent(new Event("input"));
    await settle();
    expect([canvases[1].width, canvases[1].height]).toEqual([0, 0]);

    second.assetInput.value = "";
    second.dataInput.value = picture("again");
    slots[1].updateStatus();
    await settle();
    slots[1].card.querySelector("#rookieui-img2img-reference-clear-2").click();
    await settle();
    expect([canvases[1].width, canvases[1].height]).toEqual([0, 0]);
  });

  test("the frame stands above the asset field, and on card 1 above the status", () => {
    const { slots } = buildCards(2);
    const [first, second] = slots.map((slot) => slot.card);
    expect(first.querySelector(".rookieui-shell__reference-preview").nextElementSibling.tagName).toBe("P");
    expect(second.querySelector(".rookieui-shell__reference-preview").nextElementSibling.id).toBe("asset-2");
  });
});
