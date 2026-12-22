import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test, vi } from "vitest";

import { ROOKIEUI_ICON_NAMES, createIcon, setIcon } from "../../web/rookieui_icons.js";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web");

// Spec section 5, the whole catalogue.
const SPEC_NAMES = [
  "queue", "info", "brush", "send", "image", "upscale", "controls", "history", "fullscreen", "fullscreen-exit",
  "dice", "lock", "dot", "folder", "trash", "reset", "undo", "redo", "upload", "bolt", "busy", "eraser", "marquee",
  "hand", "arrow-left", "arrow-right", "arrow-up", "arrow-down", "chevron-right", "chevron-down", "plus", "plug",
  "keyboard", "globe-check", "ban", "copy", "bookmark", "chevron-up", "swap", "clock", "command", "info-circle",
  "gear", "palette", "tooltip", "globe", "external", "check", "star", "warning", "minus", "skip",
];

// Drawn on the boards for the feature panels; no script calls them.
const WITHOUT_CALLER = ["star", "warning", "minus", "skip"];

// The blocks the character icons came from.
const ICON_CHARACTERS = /[\u2190-\u21FF\u2300-\u27BF\u2900-\u297F\u2B00-\u2BFF\u25A0-\u25FF\u24B6-\u24E9\u{1F300}-\u{1FAFF}]/u;
// Two ADetailer field labels are text, not icons: allowed by their full source text, in their file only.
const ALLOWED_TEXT = {
  "sidebar_tabs/rookieui_adetailer_units.js": ['"Mask x (\\u2192) offset"', '"Mask y (\\u2191) offset"'],
};
const ICON_TEXT_WRITE = /\b\w*(?:icon|Icon|caret|Caret)\w*\??\.textContent\s*=(?!=)/;

function shippedScripts(directory = webRoot) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "tests" ? [] : shippedScripts(target);
    return entry.name.endsWith(".js") ? [path.relative(webRoot, target).replaceAll("\\", "/")] : [];
  });
}

const read = (relativePath) => fs.readFileSync(path.join(webRoot, relativePath), "utf8");

// An escape draws the same glyph as the character, so it is read as the character.
const decodeEscapes = (source) =>
  source.replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g, (_, braced, plain) =>
    braced ? String.fromCodePoint(Number.parseInt(braced, 16)) : String.fromCharCode(Number.parseInt(plain, 16)),
  );

function offendingLines(relativePath, pattern) {
  let source = read(relativePath);
  for (const text of ALLOWED_TEXT[relativePath] ?? []) source = source.replaceAll(text, '""');
  return decodeEscapes(source)
    .split("\n")
    .flatMap((line, index) => (pattern.test(line) ? [`${relativePath}:${index + 1}: ${line.trim()}`] : []));
}

describe("icon catalogue", () => {
  test("holds exactly the names of the spec and is frozen", () => {
    expect([...ROOKIEUI_ICON_NAMES].sort()).toEqual([...SPEC_NAMES].sort());
    expect(Object.isFrozen(ROOKIEUI_ICON_NAMES)).toBe(true);
  });

  test.each(SPEC_NAMES)("draws %s as one decorative line icon", (name) => {
    const icon = createIcon(name);
    expect(icon.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(icon.getAttribute("data-icon")).toBe(name);
    expect(icon.getAttribute("stroke")).toBe("currentColor");
    expect(icon.getAttribute("fill")).toBe("none");
    expect(icon.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.childElementCount).toBeGreaterThan(0);
  });

  test("draws a dot for a name it does not know", () => {
    const warn = vi.spyOn(console, "debug").mockImplementation(() => {});
    expect(createIcon("no-such-icon").getAttribute("data-icon")).toBe("dot");
    expect(createIcon("toString").getAttribute("data-icon")).toBe("dot");
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test("setIcon swaps and swaps back, leaving one icon and no text", () => {
    const host = document.createElement("span");
    host.textContent = "text";
    for (const name of ["fullscreen", "fullscreen-exit", "fullscreen"]) {
      setIcon(host, name);
      expect(host.childNodes).toHaveLength(1);
      expect(host.firstElementChild.getAttribute("data-icon")).toBe(name);
      expect(host.textContent).toBe("");
    }
  });
});

describe("shipped scripts", () => {
  test("use every catalogue name but the four drawn for the feature panels", () => {
    const sources = shippedScripts()
      .filter((file) => file !== "rookieui_icons.js")
      .map(read)
      .join("\n");
    // "dot" is the fallback of the catalogue itself.
    const unused = SPEC_NAMES.filter((name) => name !== "dot" && !sources.includes(`"${name}"`));
    expect(unused.filter((name) => !WITHOUT_CALLER.includes(name))).toEqual([]);
  });

  test("hold no character icon, written or escaped", () => {
    expect(shippedScripts().flatMap((file) => offendingLines(file, ICON_CHARACTERS))).toEqual([]);
  });

  test("never write text onto an icon element", () => {
    expect(shippedScripts().flatMap((file) => offendingLines(file, ICON_TEXT_WRITE))).toEqual([]);
  });
});
