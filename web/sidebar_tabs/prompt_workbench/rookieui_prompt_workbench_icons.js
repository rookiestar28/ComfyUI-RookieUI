// Icon helpers of the Prompt Workbench. They live here because its shell has no size budget left.
import { setIcon } from "../../rookieui_icons_deps.js";

export function applyIconButtonLabel(button, icon, label) {
  setIcon(button, icon);
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
}

export function appendIconSpan(parent, className, icon) {
  const span = document.createElement("span");
  span.className = className;
  setIcon(span, icon);
  parent.appendChild(span);
  return span;
}
