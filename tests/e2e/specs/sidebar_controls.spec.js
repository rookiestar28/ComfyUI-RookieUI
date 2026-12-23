import { expect, test } from "@playwright/test";

const computed = (locator, property) => locator.evaluate((node, name) => getComputedStyle(node)[name], property);

async function openShell(page, colorScheme = "dark") {
  await page.emulateMedia({ colorScheme, reducedMotion: "no-preference", forcedColors: "none" });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
}

// A button of its own, so that a face is measured without the XYZ rules that still repaint the only danger button.
async function addProbeButton(page, modifier) {
  await page.evaluate((name) => {
    const button = document.createElement("button");
    button.type = "button";
    button.id = "probe";
    button.className = `rookieui-shell__button ${name}`;
    button.textContent = "Probe";
    document.querySelector(".rookieui-shell__header-actions").appendChild(button);
  }, modifier);
  return page.locator("#probe");
}

async function press(page, locator) {
  await locator.hover();
  await page.mouse.down();
}

// Releasing outside the button ends the press without a click.
async function releaseElsewhere(page) {
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

const THEMES = [
  { theme: "dark", ink: "rgb(245, 245, 247)", well: "rgb(16, 17, 20)", heroInk: "rgb(255, 250, 242)" },
  { theme: "light", ink: "rgb(29, 29, 31)", well: "rgb(255, 255, 255)", heroInk: "rgb(255, 248, 241)" },
];

for (const { theme, ink, well, heroInk } of THEMES) {
  test(`base controls carry the ${theme} values`, async ({ page }) => {
    await openShell(page, theme);
    const shell = page.locator(".rookieui-shell");
    const prompt = page.locator("#rookieui-prompt");
    const hero = page.locator("#rookieui-txt2img-submit");

    expect(await computed(shell, "color")).toBe(ink);
    expect(await computed(prompt, "backgroundColor")).toBe(well);
    expect(await computed(prompt, "borderRadius")).toBe("7px");
    expect(await computed(page.locator("select.rookieui-shell__select").first(), "borderRadius")).toBe("7px");
    expect(await computed(hero, "borderRadius")).toBe("7px");
    expect(await computed(hero, "color")).toBe(heroInk);
    expect(await computed(hero, "backgroundImage")).toContain("linear-gradient");
    expect(await computed(page.locator(".rookieui-shell__mini-action--icon").first(), "borderRadius")).toBe("9px");
    // A card, and a block inside it drawn as a flat plate.
    const card = page.locator("#rookieui-txt2img-generation-section");
    expect(await computed(card, "borderRadius")).toBe("12px");
    // 16px from the card edge to its content; the card's 1px transparent border is part of it.
    const inset = await card.evaluate((node) => {
      const outer = node.getBoundingClientRect();
      const inner = node.firstElementChild.getBoundingClientRect();
      return [Math.round(inner.left - outer.left), Math.round(inner.top - outer.top)];
    });
    expect(inset).toEqual([16, 16]);
    expect(await computed(page.locator("#rookieui-advanced-controls"), "borderRadius")).toBe("12px");
    expect(await computed(page.locator("select.rookieui-shell__select").first(), "height")).toBe("32px");
    expect(await computed(prompt, "fontSize")).toBe("13px");
    expect(await computed(page.locator("#rookieui-steps-slider"), "height")).toBe("6px");
  });
}

test("a switch toggles by click and by Space and reports its state", async ({ page }) => {
  await openShell(page);
  const input = page.locator("#rookieui-hires-enabled");
  const on = page.getByRole("switch", { name: "Enable Hires fix", checked: true });

  await expect(input).toHaveAttribute("role", "switch");
  await expect(on).toHaveCount(0);
  await input.click();
  await expect(on).toHaveCount(1);
  // A click leaves no focus ring behind.
  expect(await computed(input, "outlineStyle")).toBe("none");
  await input.press("Space");
  await expect(on).toHaveCount(0);
  expect(await computed(input, "outlineStyle")).toBe("solid");
});

test("a switch that is on is blue, not the accent", async ({ page }) => {
  await openShell(page);
  const input = page.locator("#rookieui-hires-enabled");
  await input.check();
  expect(await computed(input, "backgroundImage")).toContain("rgb(78, 134, 235)");
});

test("every switch is 36 by 22 wherever it is", async ({ page }) => {
  await openShell(page);
  const sizes = await page.locator('input[role="switch"]').evaluateAll((nodes) =>
    nodes.map((node) => `${node.id} ${getComputedStyle(node).width} ${getComputedStyle(node).height}`),
  );
  // Five unit toggles in three ControlNet units of two panes alone make thirty.
  expect(sizes.length).toBeGreaterThanOrEqual(30);
  expect(sizes.filter((line) => !line.endsWith(" 36px 22px"))).toEqual([]);
  await expect(page.locator('.rookieui-shell__xyz-plot-choice-option input[role="switch"]')).toHaveCount(0);
});

test("the focus ring shows after Tab", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-prompt").focus();
  await page.keyboard.press("Tab");
  const ring = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return [document.activeElement.id === "rookieui-prompt", style.outlineStyle, style.outlineWidth];
  });
  expect(ring).toEqual([false, "solid", "2px"]);
});

// The boards have one ring, the 2px keyboard one. A mouse click must leave no 1px ring and no accent edge.
test("a clicked select shows no 1 px ring", async ({ page }) => {
  await openShell(page);
  const select = page.locator("#rookieui-preset");
  const edge = await computed(select, "borderTopColor");
  await select.click();
  const state = await select.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      focused: document.activeElement === node,
      ring: node.matches(":focus-visible") ? style.outlineWidth : style.outlineStyle,
      edge: style.borderTopColor,
    };
  });

  expect(state.focused).toBe(true);
  // Either no ring at all, or the 2px one where a browser counts the click as focus-visible.
  expect(["none", "2px"]).toContain(state.ring);
  expect(state.edge).toBe(edge);
});

test("a press moves 1px, and not under reduced motion", async ({ page }) => {
  await openShell(page);
  const probe = await addProbeButton(page, "rookieui-shell__button--secondary");

  await press(page, probe);
  expect(await computed(probe, "transform")).toBe("matrix(1, 0, 0, 1, 0, 1)");
  await releaseElsewhere(page);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await press(page, probe);
  expect(await computed(probe, "transform")).toBe("none");
  await releaseElsewhere(page);
});

test("a pressed danger button takes its own darker face", async ({ page }) => {
  await openShell(page);
  const probe = await addProbeButton(page, "rookieui-shell__button--danger");
  await page.mouse.move(0, 0);
  const shadow = await computed(probe, "boxShadow");

  await press(page, probe);
  expect(await computed(probe, "backgroundImage")).toContain("rgb(59, 32, 35)");
  expect(await computed(probe, "boxShadow")).not.toBe(shadow);
  await releaseElsewhere(page);
});

test("a switch disabled on its own is faded", async ({ page }) => {
  await openShell(page);
  const input = page.locator("#rookieui-hires-enabled");
  await input.evaluate((node) => {
    node.disabled = true;
  });
  expect(await computed(input, "opacity")).toBe("0.5");
});

test("a greyed unit switch or section switch is not faded twice", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-preset").selectOption("z_image_turbo");
  await page.locator("#rookieui-txt2img-controlnet-section").evaluate((node) => {
    node.open = true;
  });
  await page.locator("#rookieui-txt2img-controlnet-enabled-0").check();

  const other = page.locator("#rookieui-txt2img-controlnet-enabled-1");
  await expect(other).toBeDisabled();
  await expect(other).toHaveAttribute("role", "switch");
  await expect(other).toHaveCSS("opacity", "1");
  await expect(page.locator("#rookieui-txt2img-controlnet-enabled-field-1")).toHaveCSS("opacity", "0.5");

  // A whole section the model does not take.
  await page.locator("#rookieui-preset").selectOption("flux");
  const hires = page.locator("#rookieui-hires-enabled");
  await expect(hires).toBeDisabled();
  await expect(hires).toHaveCSS("opacity", "1");
});

test("forced colours give the check, radio and switch inputs back to the browser", async ({ page }) => {
  await openShell(page);
  const appearances = () =>
    page.evaluate(() =>
      [
        'input[role="switch"]',
        "#rookieui-seed-extra",
        '.rookieui-shell__controlnet-radio-option input[type="radio"]',
      ].map((selector) => getComputedStyle(document.querySelector(selector)).appearance),
    );

  expect(await appearances()).toEqual(["none", "none", "none"]);
  await page.emulateMedia({ forcedColors: "active" });
  expect(await appearances()).toEqual(["auto", "auto", "auto"]);
});

// Outside inpainting Img2Img switches its mask fields off. They must not look like the fields that still work.
const DISABLED_FIELDS = [
  { theme: "dark", ink: "rgb(245, 245, 247)", off: "rgb(111, 115, 125)", value: "rgb(95, 151, 255)", chevron: "%236f737d" },
  { theme: "light", ink: "rgb(29, 29, 31)", off: "rgb(160, 163, 171)", value: "rgb(78, 134, 235)", chevron: "%23a0a3ab" },
];

for (const { theme, ink, off, value, chevron } of DISABLED_FIELDS) {
  test(`a disabled field looks disabled in the ${theme} theme`, async ({ page }) => {
    await openShell(page, theme);
    await page.locator("#rookieui-tab-img2img").click();
    const select = page.locator("#rookieui-img2img-mask-mode");
    const number = page.locator("#rookieui-mask-blur");
    const slider = page.locator("#rookieui-mask-blur-slider");

    await expect(select).toBeDisabled();
    await expect(select).toHaveCSS("color", off);
    await expect(select).toHaveCSS("cursor", "not-allowed");
    expect(await computed(select, "backgroundImage")).toContain(chevron);
    await expect(number).toBeDisabled();
    await expect(number).toHaveCSS("color", off);
    await expect(slider).toBeDisabled();
    expect(await computed(slider, "backgroundImage")).toContain(off);
    expect(await computed(slider, "backgroundImage")).not.toContain(value);

    await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
    await expect(select).toBeEnabled();
    await expect(select).toHaveCSS("color", ink);
    expect(await computed(select, "backgroundImage")).not.toContain(chevron);
    await expect(number).toHaveCSS("color", ink);
    expect(await computed(slider, "backgroundImage")).toContain(value);
  });
}

test("a field in a greyed section is not faded twice", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-preset").selectOption("flux");
  for (const id of ["#rookieui-hires-upscale-method", "#rookieui-hires-steps"]) {
    const field = page.locator(id);
    await expect(field).toBeDisabled();
    await expect(field).toHaveCSS("color", "rgb(245, 245, 247)");
  }
});
