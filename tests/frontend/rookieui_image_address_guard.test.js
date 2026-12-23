// Guards for the two places that set a picture address from the DOM: a value that is not a picture reaches no
// element, and creates none.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  createControlNetPreviewStage,
  setControlNetPreview,
} from "../../web/sidebar_tabs/controlnet/rookieui_controlnet_preview_surface.js";
import { createImg2ImgMaskCanvasEditor } from "../../web/sidebar_tabs/rookieui_img2img_mask_editor.js";

const NOT_PICTURES = ['<img src=x onerror="window.__pwned = 1">', "javascript:window.__pwned = 1", "plain words"];
const PICTURE = "data:image/png;base64,source";

function carriers(root, value) {
  return [root, ...root.querySelectorAll("*")].filter(
    (node) =>
      Array.from(node.attributes).some((attribute) => attribute.value.includes(value)) ||
      Array.from(node.childNodes).some((child) => child.nodeType === 3 && child.textContent.includes(value)),
  );
}

const count = (root) => root.querySelectorAll("*").length;

function createInput(value = "") {
  const input = document.createElement("input");
  input.value = value;
  return input;
}

describe("picture addresses", () => {
  let originalImage;
  let originalGetContext;
  let originalToDataUrl;

  beforeEach(() => {
    document.body.innerHTML = "";
    originalImage = global.Image;
    originalGetContext = HTMLCanvasElement.prototype.getContext;
    originalToDataUrl = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,mask";
    // Like a browser: only a picture loads.
    global.Image = class {
      set src(value) {
        this.naturalWidth = 256;
        this.naturalHeight = 256;
        queueMicrotask(() => (value.startsWith("data:image/") ? this.onload?.() : this.onerror?.(new Error("load"))));
      }
    };
    HTMLCanvasElement.prototype.getContext = () => ({
      save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke: vi.fn(), drawImage: vi.fn(), putImageData: vi.fn(),
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })),
    });
  });

  afterEach(() => {
    global.Image = originalImage;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    HTMLCanvasElement.prototype.toDataURL = originalToDataUrl;
  });

  test("the ControlNet preview takes only a picture address", () => {
    const preview = createControlNetPreviewStage({
      idPrefix: "guard",
      index: 0,
      appendTextElement: (parent, tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = text;
        parent.appendChild(node);
        return node;
      },
      createInput: (type, id) => Object.assign(document.createElement("input"), { type, id }),
    });
    document.body.appendChild(preview.dualPane);
    const before = count(preview.dualPane);
    for (const value of NOT_PICTURES) {
      setControlNetPreview(preview, { imageData: value });
      expect(carriers(preview.dualPane, value), value).toEqual([]);
      expect(preview.previewImage.hasAttribute("src"), value).toBe(false);
      expect(count(preview.dualPane), value).toBe(before);
    }
    setControlNetPreview(preview, { imageData: PICTURE });
    expect(preview.previewImage.getAttribute("src")).toBe(PICTURE);
  });

  test("the mask editor shows only what has loaded as a picture", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const imageDataInput = createInput("");
    const editor = createImg2ImgMaskCanvasEditor({
      idPrefix: "guard-mask",
      parent,
      modeInput: createInput("inpaint"),
      imageDataInput,
      imageAssetInput: createInput(""),
      maskDataInput: createInput(""),
      maskAssetInput: createInput(""),
      resolveExecutionMode: () => "inpaint",
      maskCanvasContract: { stageMaskData: vi.fn(), applyStagedMask: vi.fn() },
      syncBoundControls: vi.fn(),
      allowJsdomCanvas: true,
    });
    const picture = parent.querySelector(".rookieui-shell__mask-editor-source");
    // IMPORTANT: record every address the picture is given. One that does not load is removed again, so the end state
    // alone looks the same when the address was set before it had loaded.
    const given = [];
    Object.defineProperty(picture, "src", {
      configurable: true,
      get: () => picture.getAttribute("src") ?? "",
      set: (value) => {
        given.push(value);
        picture.setAttribute("src", value);
      },
    });
    await editor.refreshFromInputs();
    const before = count(parent);
    for (const value of NOT_PICTURES) {
      imageDataInput.value = value;
      await editor.refreshFromInputs();
      expect(given, value).toEqual([]);
      expect(carriers(parent, value), value).toEqual([]);
      expect(picture.hasAttribute("src"), value).toBe(false);
      expect(count(parent), value).toBe(before);
    }
    imageDataInput.value = PICTURE;
    await editor.refreshFromInputs();
    expect(picture.getAttribute("src")).toBe(PICTURE);
    expect(given).toEqual([PICTURE]);
  });
});
