// @vitest-environment node
// Guards the sidebar's colour, contrast, radius and type system.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../../web");
const TOKEN_FILE = "rookieui_tokens.css";
const THEMES = ["dark", "light"];
const STYLESHEETS = readdirSync(WEB).filter((name) => name.endsWith(".css")).sort();

function readCss(name) {
  return readFileSync(join(WEB, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}

// Innermost blocks only, which also reaches the rules inside @media and @supports.
function parseRules(css) {
  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selector, body]) => ({
    selector: selector.trim().replace(/\s+/g, " "),
    declarations: body
      .split(";")
      .map((entry) => entry.trim())
      .filter((entry) => entry.includes(":"))
      .map((entry) => [entry.slice(0, entry.indexOf(":")).trim(), entry.slice(entry.indexOf(":") + 1).trim()]),
  }));
}

const RULES = STYLESHEETS.flatMap((name) => parseRules(readCss(name)).map((rule) => ({ ...rule, file: name })));

function themeTokens(theme) {
  const tokens = {};
  const selectors = [".rookieui-shell"];
  if (theme === "dark") {
    selectors.push('.rookieui-shell[data-theme="dark"]');
  }
  const rules = parseRules(readCss(TOKEN_FILE));
  for (const selector of selectors) {
    for (const rule of rules.filter((entry) => entry.selector === selector)) {
      for (const [name, value] of rule.declarations) {
        tokens[name] = value;
      }
    }
  }
  return tokens;
}

const TOKENS = Object.fromEntries(THEMES.map((theme) => [theme, themeTokens(theme)]));

function resolveValue(theme, value, depth = 0) {
  if (depth > 10) {
    return value;
  }
  const next = value.replace(/var\(\s*(--rookieui-[a-z0-9-]+)\s*\)/g, (match, name) => TOKENS[theme][name] ?? match);
  return next === value ? value : resolveValue(theme, next, depth + 1);
}

const token = (theme, name) => resolveValue(theme, `var(--rookieui-${name})`);
const normalize = (value) => value.toLowerCase().replace(/\s+/g, "").replace(/(^|[(,])0\./g, "$1.");

function listScripts(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "tests" ? [] : listScripts(path);
    }
    return entry.name.endsWith(".js") ? [path] : [];
  });
}

// Spec section 3: [dark, light].
const VALUES = {
  "bg-root": ["#17181b", "#f5f5f7"],
  "bg-panel": ["#1f2024", "#ffffff"],
  "bg-panel-soft": ["#25262a", "#f5f5f7"],
  "bg-elevated": ["#2b2c31", "#e6e7ec"],
  "bg-input": ["#101114", "#ffffff"],
  border: ["rgba(255,255,255,.08)", "rgba(0,0,0,.1)"],
  "text-primary": ["#f5f5f7", "#1d1d1f"],
  "text-secondary": ["#c3c6cf", "#4a4d55"],
  "text-muted": ["#9a9ea9", "#555962"],
  "text-disabled": ["#6f737d", "#a0a3ab"],
  accent: ["#ff9a32", "#ff8a1c"],
  "accent-strong": ["#ff6d00", "#ff6a00"],
  "accent-ink": ["#ff9a32", "#a34400"],
  "accent-ink-raised": ["#ffb066", "#a34400"],
  "accent-ring": ["#ff9a32", "#d95f00"],
  "text-inverse": ["#fffaf2", "#fff8f1"],
  "hint-ink": ["#6ea8ff", "#1a56c4"],
  value: ["#5f97ff", "#4e86eb"],
  "danger-ink": ["#ffa39e", "#b3211f"],
  "tone-ok": ["#3ecf8e", "#1b6e47"],
  "tone-info": ["#58b0f0", "#17629a"],
  "tone-warn": ["#e8b13a", "#7d5713"],
  "tone-bad": ["#ff5f5f", "#a32307"],
  "tone-idle": ["#afb6c1", "#454e5b"],
  "tone-metadata": ["#f1c75b", "#7d5713"],
  "tone-inpaint": ["#b49aff", "#5b21b6"],
  "tone-extras": ["#ef8da9", "#a12a55"],
  "tone-queue": ["#58b0f0", "#17629a"],
  "tone-transfer": ["#3ecf8e", "#1b6e47"],
  "tone-danger": ["#ffa39e", "#b3211f"],
  "tone-neutral": ["#c3c6cf", "#4a4d55"],
  // Spec D2: the slider's recessed track and white knob are those of the boards.
  "face-key-track": ["#0c0d0f", "#d9dbe1"],
  "slider-knob-top": ["#ffffff", "#ffffff"],
  "slider-knob-bottom": ["#d9dce3", "#d9dce3"],
};

// Names the shipped styles already used without a definition.
const ALIASES = {
  "text-strong": "text-primary",
  "bg-shell": "bg-root",
  "bg-muted": "bg-panel-soft",
  "border-muted": "border",
  muted: "text-muted",
  danger: "danger-ink",
};

// Spec D1 and D2: these stay what 1.2.2 shipped. [dark, light].
const UNCHANGED = {
  "slider-accent": ["#4e86eb", "#4e86eb"],
  value: ["#5f97ff", "#4e86eb"],
};
const PRIMARY_FACE = "linear-gradient(180deg, color-mix(in srgb, var(--rookieui-accent) 92%, white 6%), var(--rookieui-accent-strong))";

const SURFACES = ["bg-root", "bg-panel", "bg-panel-soft", "bg-elevated", "bg-input"];
const PLATES = ["bg-root", "bg-panel", "bg-panel-soft"];
const ICON_TONES = [
  "tone-metadata", "tone-inpaint", "tone-extras", "tone-queue", "tone-transfer", "tone-danger", "tone-neutral",
];
const CHIP_TONES = ["tone-ok", "tone-info", "tone-warn", "tone-bad", "tone-idle"];
// Spec D3: the owner chose the white label on the orange face, knowing it is below 4.5:1.
const CONTRAST_EXCEPTION = "text-inverse on face-primary";

function channels(colour) {
  const hex = colour.trim().replace("#", "");
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  expect(full, `not an opaque hex colour: ${colour}`).toMatch(/^[0-9a-f]{6}$/i);
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16));
}

function luminance(values) {
  const [r, g, b] = values.map((value) => {
    const unit = value / 255;
    return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(first, second) {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

const stops = (theme, name) => (token(theme, name).match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) ?? []).map(channels);
const solid = (theme, name) => channels(token(theme, name));
const tint = (ink, surface) => ink.map((value, index) => Math.round(value * 0.14 + surface[index] * 0.86));

function contrastPairs(theme) {
  const pairs = [];
  const add = (name, ink, grounds, floor) => {
    expect(grounds.length, `${theme}: no colour to compare for ${name}`).toBeGreaterThan(0);
    for (const ground of grounds) {
      pairs.push({ name, got: ratio(solid(theme, ink), ground), floor });
    }
  };
  for (const ink of ["text-primary", "text-secondary", "text-muted"]) {
    for (const surface of SURFACES) add(`${ink} on ${surface}`, ink, [solid(theme, surface)], 4.5);
  }
  for (const ink of ["accent-ink", "hint-ink", "danger-ink"]) {
    for (const surface of PLATES) add(`${ink} on ${surface}`, ink, [solid(theme, surface)], 4.5);
  }
  for (const ink of ["text-primary", "text-secondary", "accent-ink-raised"]) {
    add(`${ink} on face-button`, ink, stops(theme, "face-button"), 4.5);
  }
  add("text-primary on face-key-selected", "text-primary", stops(theme, "face-key-selected"), 4.5);
  add("danger-ink on face-danger", "danger-ink", stops(theme, "face-danger"), 4.5);
  add("danger-ink on face-danger-pressed", "danger-ink", stops(theme, "face-danger-pressed"), 4.5);
  add(CONTRAST_EXCEPTION, "text-inverse", stops(theme, "face-primary"), 4.5);
  for (const tone of CHIP_TONES) {
    // A chip on a plate mixes its tint over the well, not over the plate (spec section 4).
    for (const surface of ["bg-input", "bg-panel"]) {
      add(`${tone} chip on ${surface}`, tone, [tint(solid(theme, tone), solid(theme, surface))], 4.5);
    }
  }
  // The PNG Info source chip lies on a plate, so no pair above covers it.
  add("tone-ok chip on bg-panel-soft", "tone-ok", [tint(solid(theme, "tone-ok"), solid(theme, "bg-panel-soft"))], 4.5);
  for (const tone of ICON_TONES) {
    add(`${tone} icon on face-button`, tone, stops(theme, "face-button"), 3);
    add(`${tone} icon on face-tile`, tone, stops(theme, "face-tile"), 3);
  }
  for (const surface of SURFACES) add(`accent-ring on ${surface}`, "accent-ring", [solid(theme, surface)], 3);
  // Every stop of the thumb against every stop of the track that is on.
  for (const thumb of ["switch-thumb-top", "switch-thumb-bottom"]) {
    for (const track of ["switch-on-top", "switch-on"]) add(`${thumb} on ${track}`, thumb, [solid(theme, track)], 3);
  }
  return pairs;
}

describe("sidebar design tokens", () => {
  test("every custom property the shipped files read is defined", () => {
    const sources = [
      ...STYLESHEETS.map((name) => readCss(name)),
      ...listScripts(WEB).map((path) => readFileSync(path, "utf8")),
    ];
    const defined = new Set(
      RULES.flatMap((rule) => rule.declarations.map(([name]) => name)).filter((name) => name.startsWith("--")),
    );
    const used = new Set();
    for (const source of sources) {
      for (const [, name] of source.matchAll(/setProperty\(\s*["'](--rookieui-[a-z0-9-]+)["']/g)) defined.add(name);
      for (const [, name] of source.matchAll(/var\(\s*(--rookieui-[a-z0-9-]+)/g)) used.add(name);
    }
    expect([...used].filter((name) => !defined.has(name)).sort()).toEqual([]);
  });

  test.each(THEMES)("P1: the %s theme resolves every token to the spec value", (theme) => {
    const column = THEMES.indexOf(theme);
    const expected = Object.fromEntries(Object.entries(VALUES).map(([name, pair]) => [name, normalize(pair[column])]));
    const actual = Object.fromEntries(Object.keys(VALUES).map((name) => [name, normalize(token(theme, name))]));
    expect(actual).toEqual(expected);
    for (const [alias, target] of Object.entries(ALIASES)) {
      expect(token(theme, alias), alias).toBe(token(theme, target));
    }
  });

  test.each(THEMES)("P2: text reaches 4.5:1 and icons and rings 3:1 in the %s theme", (theme) => {
    const failing = contrastPairs(theme)
      .filter((pair) => pair.got < pair.floor && pair.name !== CONTRAST_EXCEPTION)
      .map((pair) => `${pair.name} ${pair.got.toFixed(2)}`);
    expect(failing).toEqual([]);
  });

  test.each(THEMES)("P3: orange faces and the slider fill are unchanged in the %s theme", (theme) => {
    const column = THEMES.indexOf(theme);
    for (const [name, pair] of Object.entries(UNCHANGED)) {
      expect(normalize(token(theme, name)), name).toBe(normalize(pair[column]));
    }
    expect(TOKENS[theme]["--rookieui-face-primary"]).toBe(PRIMARY_FACE);
    expect(normalize(token(theme, "switch-on"))).toBe("#4e86eb");
    expect(token(theme, "switch-on")).not.toBe(token(theme, "accent"));
  });

  test("P4: no colour literal outside the token file", () => {
    // The XYZ action colours go with the panel restyle, which removes these three entries.
    const allowed = [
      ".rookieui-shell__xyz-plot-action--estimate",
      ".rookieui-shell__xyz-plot-action--refresh",
      ".rookieui-shell__xyz-plot-action--danger",
    ];
    const literal = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(white|black)\b/i;
    const found = RULES.filter((rule) => rule.file !== TOKEN_FILE && !allowed.includes(rule.selector)).flatMap(
      (rule) =>
        rule.declarations
          .filter(([, value]) => literal.test(value))
          .map(([name, value]) => `${rule.file} ${rule.selector} ${name}: ${value}`),
    );
    expect(found).toEqual([]);
  });

  test("P4: every radius is on the shape scale or fully round", () => {
    // Control 7, plate 8, tile 9, pill 10, card 12, group 14, title bar 16; 50% and 999px are round shapes.
    const scale = new Set(["0", "7px", "8px", "9px", "10px", "12px", "14px", "16px", "50%", "999px", "inherit"]);
    // The 5px check radius belongs to the checkbox rule alone.
    const checkbox = /\.rookieui-shell__checkbox(?![-_a-z])/;
    const found = RULES.flatMap((rule) => {
      const allowed = checkbox.test(rule.selector) ? new Set([...scale, "5px"]) : scale;
      return rule.declarations
        .filter(([name]) => /^border(-[a-z]+)*-radius$/.test(name))
        .filter(([, value]) => !resolveValue("light", value).split(/[\s/]+/).every((part) => allowed.has(part)))
        .map(([name, value]) => `${rule.file} ${rule.selector} ${name}: ${value}`);
    });
    expect(found).toEqual([]);
    expect(token("light", "radius-check")).toBe("5px");
  });

  test("P4: no font is smaller than 11px", () => {
    const found = RULES.flatMap((rule) =>
      rule.declarations
        .filter(([name]) => name === "font-size" || name === "font")
        .filter(([, value]) => {
          const size = /(\d*\.?\d+)(px|rem)/.exec(resolveValue("light", value));
          return size !== null && Number(size[1]) * (size[2] === "rem" ? 16 : 1) < 11;
        })
        .map(([name, value]) => `${rule.file} ${rule.selector} ${name}: ${value}`),
    );
    expect(found).toEqual([]);
  });

  test("no stylesheet upper-cases text or spaces letters", () => {
    const found = RULES.flatMap((rule) =>
      rule.declarations
        .filter(
          ([name, value]) =>
            (name === "text-transform" && value.startsWith("uppercase")) ||
            (name === "letter-spacing" && !/^normal\b/.test(value)),
        )
        .map(([name, value]) => `${rule.file} ${rule.selector} ${name}: ${value}`),
    );
    expect(found).toEqual([]);
  });

  test("the control styles load after the foundation and before the panes", () => {
    const imported = Array.from(readCss("rookieui.css").matchAll(/url\("\.\/([a-z_]+\.css)"\)/g), (match) => match[1]);
    expect(imported).toEqual([
      TOKEN_FILE, "rookieui_shell_foundation.css", "rookieui_controls.css", "rookieui_panes.css",
      "rookieui_controlnet.css",
    ]);
    const extension = readFileSync(join(WEB, "rookieui_extension.js"), "utf8");
    const ids = Array.from(extension.matchAll(/\["(rookieui-styles[a-z-]*)", "/g), (match) => match[1]);
    expect(ids).toEqual([
      "rookieui-styles-tokens", "rookieui-styles", "rookieui-styles-foundation", "rookieui-styles-controls",
      "rookieui-styles-panes", "rookieui-styles-controlnet",
    ]);
  });
});
