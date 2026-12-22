// The picture of a reference card: one canvas per card, drawn from the card's data URL.
// No object URL is made, so none can leak, and a typed asset name never becomes an image source.
import { createIcon } from "../../rookieui_icons_deps.js";

const DRAWABLE = /^data:image\/(?:png|webp|jpeg)[;,]/i;
const FRAME_HEIGHT = 160;
// Used while the pane is not laid out and the frame therefore has no width.
const FRAME_WIDTH = 320;

/** One load at a time, in the order asked for, so at most one full-size picture is being decoded. */
export function createPreviewQueue() {
  let tail = Promise.resolve();
  return (task) => {
    tail = tail.then(task).catch(() => {});
    return tail;
  };
}

async function decodePicture(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  return image;
}

export function createReferencePreview({ title, readValue, isVisible, queue, loadImage = decodePicture }) {
  const frame = document.createElement("div");
  frame.className = "rookieui-shell__reference-preview";
  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", title);
  frame.append(createIcon("image"), canvas);

  // The value the canvas shows or is about to show. Empty when it has to be drawn again.
  let wanted = "";
  let destroyed = false;

  const showEmpty = () => {
    canvas.width = 0;
    canvas.height = 0;
    delete frame.dataset.filled;
  };
  showEmpty();

  const draw = async (value) => {
    if (destroyed || value !== wanted) return;
    if (!isVisible()) {
      wanted = "";
      return;
    }
    // A picture that cannot be decoded rejects here: the frame stays empty and `wanted` stops a retry.
    const image = await loadImage(value);
    // Compared again after the wait: a slower, older picture must never replace a newer one.
    if (destroyed || value !== wanted) return;
    const width = frame.clientWidth || FRAME_WIDTH;
    const scale = Math.min((width * 2) / image.naturalWidth, (FRAME_HEIGHT * 2) / image.naturalHeight);
    if (!Number.isFinite(scale) || scale <= 0) return;
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (context) {
      // The default smoothing leaves jagged edges when a large picture is drawn this small.
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    }
    frame.dataset.filled = "true";
  };

  /** Call after every change of the value or of the card's visibility. */
  const sync = () => {
    if (destroyed) return;
    const raw = String(readValue() ?? "").trim();
    const value = DRAWABLE.test(raw) ? raw : "";
    if (value === wanted) return;
    // The old picture goes at once, so that it never stands beside a newer value.
    showEmpty();
    wanted = value && isVisible() ? value : "";
    if (wanted) queue(() => draw(value));
  };

  const destroy = () => {
    destroyed = true;
    wanted = "";
    showEmpty();
  };

  return { frame, sync, destroy };
}
