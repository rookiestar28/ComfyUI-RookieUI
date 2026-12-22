// @vitest-environment node
// The words on the glass title bar stay readable whatever page content lies behind it.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const CSS = readFileSync(
  join(resolve(dirname(fileURLToPath(import.meta.url)), "../../web"), "rookieui_tokens.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

function declarations(selector) {
  const tokens = {};
  for (const [, head, body] of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (head.trim() !== selector) continue;
    for (const [, name, value] of body.matchAll(/(--rookieui-[a-z0-9-]+)\s*:\s*([^;]+);/g)) tokens[name] = value.trim();
  }
  return tokens;
}

const LIGHT = declarations(".rookieui-shell");
const THEMES = { light: LIGHT, dark: { ...LIGHT, ...declarations('.rookieui-shell[data-theme="dark"]') } };

const hex = (value) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16));
const glass = (value) => value.match(/[\d.]+/g).map(Number);

function luminance(channels) {
  const [r, g, b] = channels.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

describe.each(Object.keys(THEMES))("glass title bar, %s", (theme) => {
  const tokens = THEMES[theme];
  const [r, g, b, alpha] = glass(tokens["--rookieui-glass-fill"]);

  test("the solid fallback is the glass colour without its transparency", () => {
    expect(hex(tokens["--rookieui-glass-solid"])).toEqual([r, g, b]);
  });

  // A focused control on the bar stands its ring on the solid colour, not on the glass.
  test("the focus ring keeps 3:1 on its ground", () => {
    expect(contrast(hex(tokens["--rookieui-accent-ring"]), hex(tokens["--rookieui-glass-solid"])))
      .toBeGreaterThanOrEqual(3);
  });

  // Blur and saturate stay inside the colour range, so white and black behind the bar are the worst cases.
  test.each([["white", 255], ["black", 0]])("words keep 4.5:1 over %s content", (_name, behind) => {
    const ground = [r, g, b].map((channel) => channel * alpha + behind * (1 - alpha));
    for (const ink of ["--rookieui-text-primary", "--rookieui-text-secondary"]) {
      expect(contrast(hex(tokens[ink]), ground), ink).toBeGreaterThanOrEqual(4.5);
    }
  });
});
