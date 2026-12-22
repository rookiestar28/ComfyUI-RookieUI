// Every icon of the sidebar. Shapes are frozen data and nodes are built with createElementNS: no markup is parsed.
// The module keeps no state, so loading it twice is harmless.
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const path = (d, extra) => Object.freeze(["path", Object.freeze({ d, ...extra })]);
const circle = (cx, cy, r) => Object.freeze(["circle", Object.freeze({ cx, cy, r })]);
const rect = (x, y, width, height, rx) => Object.freeze(["rect", Object.freeze({ x, y, width, height, rx })]);
const DOTS = Object.freeze({ "stroke-width": 2.6 });

const SHAPES = Object.freeze({
  queue: [path("M4 6h16M4 12h16M4 18h10")],
  info: [path("M7 3h7l5 5v13H7z"), path("M14 3v5h5M10 13h6M10 17h6")],
  brush: [path("M20 4 10 14M8.5 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2 3 4 .8 8 0 8-3.5 0-1.7-1-3-2.5-3Z")],
  send: [path("M5 12h14M13 6l6 6-6 6")],
  image: [rect(3, 5, 18, 14, 2), circle(8.5, 10, 1.5), path("m4 17 5-4 4 3 3-2 5 4")],
  upscale: [rect(4, 12, 8, 8, 1.5), path("M14 4h6v6M20 4l-8 8M4 8V6a2 2 0 0 1 2-2h4M20 14v4a2 2 0 0 1-2 2h-2")],
  controls: [path("M4 7h10M18 7h2M4 17h2M10 17h10"), circle(16, 7, 2), circle(8, 17, 2)],
  history: [circle(12, 12, 8.5), path("M12 7v5l3 2")],
  fullscreen: [path("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5")],
  "fullscreen-exit": [path("M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5")],
  dice: [rect(4, 4, 16, 16, 3), path("M9 9h.01M15 15h.01M15 9h.01M9 15h.01", DOTS)],
  lock: [rect(5, 11, 14, 9, 2), path("M8 11V8a4 4 0 0 1 8 0v3")],
  dot: [circle(12, 12, 2.5)],
  folder: [path("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z")],
  trash: [path("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5")],
  reset: [path("M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5")],
  undo: [path("M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6")],
  redo: [path("m15 7 5 5-5 5M20 12H10a6 6 0 0 0-6 6")],
  upload: [path("M4 20h16M12 16V4M7 9l5-5 5 5")],
  bolt: [path("M13 3 5 14h6l-1 7 8-11h-6z")],
  busy: [path("M6 3h12M6 21h12M7 3c0 4 3 6 5 9-2 3-5 5-5 9M17 3c0 4-3 6-5 9 2 3 5 5 5 9")],
  eraser: [path("M9 20h11M5 15 14 6l5 5-9 9H8z")],
  marquee: [path("M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M11 4h2M11 20h2M4 11v2M20 11v2")],
  hand: [
    path(
      "M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 11V5a1.5 1.5 0 0 1 3 0v6M14 11V6.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6" +
        "c-3 0-4.5-1.5-6-4l-1.5-3a1.4 1.4 0 0 1 2.5-1.3L8 15",
    ),
  ],
  "arrow-left": [path("M19 12H5M11 6l-6 6 6 6")],
  "arrow-right": [path("M5 12h14M13 6l6 6-6 6")],
  "arrow-up": [path("M12 19V5M6 11l6-6 6 6")],
  "arrow-down": [path("M12 5v14M6 13l6 6 6-6")],
  "chevron-right": [path("m9 6 6 6-6 6")],
  "chevron-down": [path("m6 9 6 6 6-6")],
  "chevron-up": [path("m6 15 6-6 6 6")],
  plus: [path("M12 5v14M5 12h14")],
  plug: [path("M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4")],
  keyboard: [rect(3, 6, 18, 12, 2), path("M7 10h.01M11 10h.01M15 10h.01M8 14h8")],
  "globe-check": [
    circle(11, 11, 8),
    path("M3 11h16M11 3c4 4.5 4 11.5 0 16M11 3c-4 4.5-4 11.5 0 16"),
    path("m15 19 2 2 4-4"),
  ],
  ban: [circle(12, 12, 8.5), path("m6 6 12 12")],
  copy: [rect(8, 8, 12, 12, 2), path("M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2")],
  bookmark: [path("M7 4h10v16l-5-4-5 4z")],
  swap: [path("M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4")],
  clock: [circle(12, 12, 8.5), path("M12 7v5l3 2")],
  command: [
    path("M9 9h6v6H9zM9 9H7a2 2 0 1 1 2-2zM15 9V7a2 2 0 1 1 2 2zM15 15h2a2 2 0 1 1-2 2zM9 15v2a2 2 0 1 1-2-2z"),
  ],
  "info-circle": [circle(12, 12, 8.5), path("M12 11v5M12 8h.01")],
  gear: [
    circle(12, 12, 2.8),
    path(
      "M10.21 5.34L10.45 2.73L13.55 2.73L13.79 5.34L15.45 6.02L17.46 4.35L19.65 6.54L17.98 8.55L18.66 10.21" +
        "L21.27 10.45L21.27 13.55L18.66 13.79L17.98 15.45L19.65 17.46L17.46 19.65L15.45 17.98L13.79 18.66" +
        "L13.55 21.27L10.45 21.27L10.21 18.66L8.55 17.98L6.54 19.65L4.35 17.46L6.02 15.45L5.34 13.79" +
        "L2.73 13.55L2.73 10.45L5.34 10.21L6.02 8.55L4.35 6.54L6.54 4.35L8.55 6.02Z",
    ),
  ],
  palette: [
    path("M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-.5-2 1-3h2.5c2 0 3.5-1.5 3.5-4a9 9 0 0 0-9-9Z"),
    path("M7.5 11h.01M10 7.5h.01M15 7.5h.01", DOTS),
  ],
  tooltip: [path("M4 5h16v11H9l-5 4z"), path("M9 9h6M12 9v4")],
  globe: [circle(12, 12, 8.5), path("M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17")],
  external: [path("M14 5h5v5M19 5l-8 8M11 7H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-4")],
  check: [path("m5 12 5 5 9-10")],
  star: [path("m12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z")],
  warning: [path("M12 4 3 20h18zM12 10v4M12 17h.01")],
  minus: [path("M5 12h14")],
  skip: [path("M5 5l9 7-9 7zM19 5v14")],
});

const FRAME = Object.freeze({
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.8",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": "true",
  focusable: "false",
  class: "rookieui-shell__icon",
});

export const ROOKIEUI_ICON_NAMES = Object.freeze(Object.keys(SHAPES));

function createElement(tag, attributes) {
  const node = document.createElementNS(SVG_NAMESPACE, tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
  return node;
}

export function createIcon(name) {
  let known = name;
  if (!Object.hasOwn(SHAPES, name)) {
    console.debug(`RookieUI: unknown icon "${name}"`);
    known = "dot";
  }
  const icon = createElement("svg", { ...FRAME, "data-icon": known });
  SHAPES[known].forEach(([tag, attributes]) => icon.appendChild(createElement(tag, attributes)));
  return icon;
}

export function setIcon(host, name) {
  // IMPORTANT: icons are set and swapped only here; writing textContent on an icon host erases the drawing.
  // The same drawing stays in place: a new node would detach the one an event in flight points at.
  if (host.childNodes.length === 1 && host.firstElementChild?.getAttribute("data-icon") === name) return;
  host.replaceChildren(createIcon(name));
}
