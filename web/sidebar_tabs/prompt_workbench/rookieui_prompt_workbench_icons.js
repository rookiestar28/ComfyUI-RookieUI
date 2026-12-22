// Icon helpers of the Prompt Workbench. They live here because its shell has no size budget left.
import { createIcon, setIcon } from "../../rookieui_icons_deps.js";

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

/** The language key as drawn: the code in capitals, the scope, then a chevron. */
export function setLanguageLabel(button, language, scope) {
  button.textContent = `${language.toUpperCase()} / ${scope}`;
  button.append(createIcon("chevron-down"));
}
