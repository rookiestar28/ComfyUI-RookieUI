import { createIcon, setIcon } from "./rookieui_icons_deps.js";

export function createActionButton(id, text) {
  const button = document.createElement("button");
  button.id = id;
  button.className = "rookieui-shell__button rookieui-shell__button--secondary";
  button.type = "button";
  button.textContent = text;
  return button;
}

export function createMiniActionButton(id, text, icon = "") {
  const button = document.createElement("button");
  button.id = id;
  button.className = "rookieui-shell__mini-action";
  button.type = "button";
  button.textContent = text;
  if (icon) button.append(createIcon(icon));
  return button;
}

const A1111_TOOL_EMOJI_MAP = Object.freeze({
  "pi-check-square": "queue",
  "pi-trash": "trash",
  "pi-file": "info",
  "pi-pencil": "brush",
  "pi-folder-open": "queue",
  "pi-image": "image",
  "pi-star": "upscale",
  "pi-sliders-h": "controls",
  "pi-images": "history",
});

function resolveToolEmoji(iconToken) {
  if (typeof iconToken !== "string") {
    return "dot";
  }
  const normalized = iconToken.trim();
  if (!normalized) {
    return "dot";
  }
  // IMPORTANT: callers pass tool tokens, not icon-font classes; this table alone turns a token into a line icon.
  return A1111_TOOL_EMOJI_MAP[normalized] ?? normalized;
}

export function createIconActionButton(id, iconToken, labelText, tone = "neutral") {
  const button = document.createElement("button");
  const safeTone = typeof tone === "string" && tone.trim() ? tone.trim() : "neutral";
  button.id = id;
  button.className = `rookieui-shell__mini-action rookieui-shell__mini-action--icon rookieui-shell__mini-action--tone-${safeTone}`;
  button.type = "button";
  button.title = labelText;
  button.setAttribute("aria-label", labelText);

  const icon = document.createElement("span");
  icon.className = "rookieui-shell__mini-action-icon";
  setIcon(icon, resolveToolEmoji(iconToken));
  icon.setAttribute("aria-hidden", "true");
  button.appendChild(icon);
  return button;
}
