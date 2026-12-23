import { expect, test } from "@playwright/test";

async function openShell(page) {
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
}

const open = (selector) => (page) => page.locator(selector).evaluate((node) => {
  node.open = true;
});

// The five tab lists. `panel` names the panel of a tab that has no aria-controls.
const TAB_LISTS = [
  { name: "pages", list: "#rookieui-shell-tabs" },
  { name: "Txt2Img workspace", list: "#rookieui-txt2img-workspace-tabs" },
  {
    name: "Generation Modes",
    list: "#rookieui-img2img-generation-mode-tabs",
    setup: (page) => page.locator("#rookieui-tab-img2img").click(),
  },
  {
    name: "ControlNet units",
    list: "#rookieui-txt2img-controlnet-section .rookieui-shell__controlnet-tabs",
    setup: open("#rookieui-txt2img-controlnet-section"),
  },
  {
    name: "ADetailer",
    list: "#rookieui-txt2img-adetailer-tabs",
    setup: open("#rookieui-txt2img-adetailer-section"),
    panel: (index) => `#rookieui-txt2img-adetailer-panel-${index}`,
  },
];

const box = (page, selector) => page.locator(selector).boundingBox();
const near = (actual, expected) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);

for (const theme of ["light", "dark"]) {
  test(`layout: the title bar is one 48px row that holds the page keys (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openShell(page);
    const header = page.locator(".rookieui-shell__header");
    await expect(header.locator("#rookieui-shell-tabs")).toHaveCount(1);
    // The selected page key is pinned in bootstrap.spec.js; the others are medium.
    await expect(page.locator("#rookieui-tab-img2img")).toHaveCSS("font-size", "12px");
    await expect(page.locator("#rookieui-tab-img2img")).toHaveCSS("font-weight", "500");
    const bar = await header.boundingBox();
    near(bar.height, 48);
    for (const selector of ["#rookieui-shell-title", "#rookieui-shell-tabs", "#rookieui-view-github"]) {
      const item = await box(page, selector);
      expect(item.y).toBeGreaterThanOrEqual(bar.y);
      expect(item.y + item.height).toBeLessThanOrEqual(bar.y + bar.height);
    }
  });
}

for (const surface of ["txt2img", "img2img"]) {
  test(`layout: ${surface} prompt cards, Generate and tiles line up`, async ({ page }) => {
    await openShell(page);
    await page.locator(`#rookieui-tab-${surface}`).click();
    const pane = `#rookieui-pane-${surface}`;
    const prompt = await box(page, `${pane} .rookieui-shell__textarea--prompt >> nth=0`);
    const negative = await box(page, `${pane} .rookieui-shell__textarea--negative >> nth=0`);
    const hero = await box(page, `#rookieui-${surface}-submit`);
    const tiles = await box(page, `${pane} .rookieui-shell__prompt-band .rookieui-shell__mini-actions`);
    const card = await box(page, `${pane} .rookieui-shell__card >> nth=0`);
    const rail = await box(page, `${pane} .rookieui-shell__prompt-band > .rookieui-shell__action-rail`);

    near(prompt.height, 160);
    near(negative.height, 124);
    near(hero.height, 80);
    near(rail.y, card.y);
    near(tiles.y, hero.y + hero.height + 12);
    near(tiles.width, hero.width);
    near(rail.width, 272);
    const negativeCard = await box(page, `${pane} .rookieui-shell__card >> nth=1`);
    near(rail.y + rail.height, negativeCard.y + negativeCard.height);

    await page.locator("#rookieui-tab-extras").click();
    expect((await box(page, "#rookieui-extras-submit")).height).toBe(hero.height);
  });
}

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=", // pragma: allowlist secret
  "base64",
);

// The picture comes from a run of the harness, through the pane's own preview path.
async function generate(page, surface) {
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html?runtimeApiFetch=1");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator(`#rookieui-tab-${surface}`).click();
  if (surface === "img2img") {
    await page
      .locator("#rookieui-img2img-image-file")
      .setInputFiles({ name: "source.png", mimeType: "image/png", buffer: PNG_1PX });
  }
  await page.locator(`#rookieui-${surface}-submit`).click();
  await expect(page.locator(`#rookieui-${surface}-preview .rookieui-shell__preview-image`)).toBeVisible();
}

for (const [surface, windowed] of [["txt2img", 428], ["img2img", 180]]) {
  test(`layout: the ${surface} preview card holds picture and keys, and fullscreen is not held back`, async ({ page }) => {
    await generate(page, surface);
    const preview = `#rookieui-${surface}-preview`;
    const card = page.locator(
      `#rookieui-pane-${surface} :is(.rookieui-shell__card, .rookieui-shell__section):has(> .rookieui-shell__preview-surface)`,
    );
    await expect(card).toHaveCount(1);
    await expect(card.locator(":scope > h3, :scope > h4")).toHaveText("Preview");
    await expect(card.locator(`${preview} .rookieui-shell__preview-image`)).toHaveCount(1);
    for (const key of ["preview-fullscreen", "preview-queue"]) {
      await expect(card.locator(`#rookieui-${surface}-${key}`)).toBeVisible();
    }
    if (surface === "img2img") {
      // A card beside Input Assets, not inside it.
      const besideAssets = await card.evaluate((node) => Boolean(
        node.previousElementSibling?.querySelector("#rookieui-img2img-image-dropzone"),
      ));
      expect(besideAssets).toBe(true);
    }

    near((await box(page, preview)).height, windowed);
    await page.locator(`#rookieui-${surface}-preview-fullscreen`).click();
    await page.waitForFunction(() => Boolean(document.fullscreenElement));
    await expect.poll(async () => (await box(page, preview)).height).toBeGreaterThan(windowed);
  });
}

test("layout: Mask Canvas reads tools, canvas, sliders, actions", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  const tops = [];
  for (const part of ["toolbar", "viewport", "controls", "actions"]) {
    tops.push((await box(page, `#rookieui-img2img-mask-editor .rookieui-shell__mask-editor-${part} >> nth=0`)).y);
  }
  for (let index = 1; index < tops.length; index += 1) expect(tops[index]).toBeGreaterThan(tops[index - 1]);
});

test("layout: the source brush sliders show only while the brush is on, and keep their values", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-tab-img2img").click();
  await page
    .locator("#rookieui-img2img-image-file")
    .setInputFiles({ name: "source.png", mimeType: "image/png", buffer: PNG_1PX });
  await expect(page.locator("#rookieui-img2img-source-canvas-preview")).toBeVisible();

  const sliders = page.locator("#rookieui-img2img-source-brush-controls");
  const key = page.locator("#rookieui-img2img-source-brush-toggle");
  const width = page.locator("#rookieui-img2img-source-brush-width");
  // Loading a picture turns the brush on; the sliders stand under the picture.
  await expect(sliders).toBeVisible();
  const picture = await box(page, "#rookieui-img2img-source-canvas-stage");
  expect((await sliders.boundingBox()).y).toBeGreaterThanOrEqual(picture.y + picture.height - 1);
  // With the mouse: the file input of the surface must not lie over the sliders.
  let choosers = 0;
  page.on("filechooser", () => { choosers += 1; });
  await width.scrollIntoViewIfNeeded();
  const track = await width.boundingBox();
  await page.mouse.click(track.x + track.width * 0.8, track.y + track.height / 2);
  await expect(width).not.toHaveValue("25");
  expect(choosers).toBe(0);
  await width.fill("40");
  await key.click();
  await expect(sliders).toBeHidden();
  await expect(width).toHaveValue("40");
  await key.click();
  await expect(sliders).toBeVisible();
  await expect(width).toHaveValue("40");
});

test("layout: the title bar holds everything at 980px and Tab follows what is seen", async ({ page }) => {
  await openShell(page);
  await page.setViewportSize({ width: 980, height: 900 });
  const overflow = await page
    .locator(".rookieui-shell__header")
    .evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Only the selected key is in the Tab order (roving tabindex), so one Tab leaves the keys for the link. Start
  // from the first key: ending on the last one first would pass even without the roving tabindex.
  await page.locator("#rookieui-tab-txt2img").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#rookieui-view-github")).toBeFocused();
});

test("layout: a prompt card lies flat by default, keeps a theme's frame and goes with its field", async ({ page }) => {
  await openShell(page);
  const negativeCard = page.locator("#rookieui-pane-txt2img .rookieui-shell__card").nth(1);
  const workbench = negativeCard.locator(".rookieui-shell__prompt-workbench");
  await page.locator("#rookieui-preset").selectOption("sd15");
  await expect(workbench).toHaveCSS("padding-top", "0px");
  await expect(workbench).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await workbench.evaluate((node) => {
    node.dataset.themeStyle = "rookieui_paper";
  });
  await expect(workbench).not.toHaveCSS("padding-top", "0px");
  await expect(workbench).toHaveCSS("border-top-width", "1px");

  // A profile without a negative prompt hides the field and the Workbench; only :has() removes the card.
  await page.locator("#rookieui-preset").selectOption("flux2_dev");
  await expect(negativeCard).toBeHidden();
});

test("layout: the ADetailer prompt boxes and the Extras button have the board heights", async ({ page }) => {
  await openShell(page);
  await open("#rookieui-txt2img-adetailer-section")(page);
  const adPanel = page.locator("#rookieui-txt2img-adetailer-panel-0");
  await expect(adPanel.locator(".rookieui-shell__textarea--prompt").first()).toHaveCSS("min-height", "54px");
  await expect(adPanel.locator(".rookieui-shell__textarea--negative").first()).toHaveCSS("min-height", "54px");
  await page.locator("#rookieui-tab-extras").click();
  near((await box(page, "#rookieui-pane-extras .rookieui-shell__button--hero")).height, 80);
});

test("layout: Resize Mode stands in the row of its label, and an edit model hides both", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-tab-img2img").click();
  const select = page.locator("#rookieui-img2img-resize-mode");
  const row = page
    .locator("#rookieui-img2img-generation-section .rookieui-shell__field")
    .filter({ has: page.locator(".rookieui-shell__field-label", { hasText: /^Resize Mode$/ }) });
  // In 1.2.2 the row holds a bare label and the select stands in Input Assets.
  await expect(row.locator("#rookieui-img2img-resize-mode")).toHaveCount(1);
  await page.locator("#rookieui-img2img-preset").selectOption("qwen_image_21_edit");
  await expect(row).toBeHidden();
  await expect(select).toBeHidden();
});

test("layout: Hires, ADetailer and ControlNet are cards of their own with summaries that follow", async ({ page }) => {
  await openShell(page);
  const generation = page.locator("#rookieui-txt2img-generation-section");
  const folds = [
    "#rookieui-advanced-controls",
    "#rookieui-txt2img-adetailer-section",
    "#rookieui-txt2img-controlnet-section",
  ];
  for (const fold of folds) await expect(generation.locator(fold)).toHaveCount(0);

  const summary = (section) => page.locator(`${section} .rookieui-shell__fold-summary`);
  await expect(summary(folds[0])).toHaveText(/^1\.5x · .+/);
  await expect(summary(folds[1])).toHaveText(/^\d+ units?$/);
  await expect(summary(folds[2])).toHaveText(/^\d+ units?$/);
  await expect(summary("#rookieui-txt2img-xyz-plot-section")).toHaveText("Idle");

  await open(folds[0])(page);
  await page.locator("#rookieui-hires-scale").fill("2");
  await expect(summary(folds[0])).toHaveText(/^2x · .+/);
});

// Dividers that stand first, last or next to each other, among the rows that take space.
const dividerFaults = (page, section) => page
  .locator(`${section} > .rookieui-shell__rows`)
  .evaluate((grid) => {
    const seen = [...grid.children].filter((node) => node.getBoundingClientRect().height > 0);
    const isDivider = (node) => Boolean(node?.classList.contains("rookieui-shell__divider"));
    const faults = seen.filter((node, index) => isDivider(node)
      && (index === 0 || index === seen.length - 1 || isDivider(seen[index - 1])));
    return { faults: faults.length, dividers: seen.filter(isDivider).length };
  });

test("layout: no divider stands at an end of a card or next to another, in any mode", async ({ page }) => {
  await openShell(page);
  // The count guards against a pass with no divider at all.
  expect(await dividerFaults(page, "#rookieui-txt2img-generation-section")).toEqual({ faults: 0, dividers: 3 });
  await page.locator("#rookieui-tab-img2img").click();
  for (const mode of ["img2img", "sketch", "inpaint", "inpaint_sketch", "inpaint_upload", "batch"]) {
    await page.locator(`#rookieui-img2img-generation-mode-${mode}`).click();
    // The mask fields show in every mode, so both dividers do.
    expect(await dividerFaults(page, "#rookieui-img2img-generation-section"), mode).toEqual({ faults: 0, dividers: 2 });
  }

  // Input Assets: the rule before Mask Canvas goes when the model hides everything after it.
  const rule = page.locator(
    "#rookieui-pane-img2img .rookieui-shell__section--soft:has(> #rookieui-img2img-image-dropzone) > .rookieui-shell__divider",
  );
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  await expect(rule).toBeVisible();
  await page.locator("#rookieui-img2img-preset").selectOption("qwen_image_21_edit");
  await expect(rule).toBeHidden();
  expect((await dividerFaults(page, "#rookieui-img2img-generation-section")).faults).toBe(0);
});

test("layout: the status is drawn from its sentence, which stays in the node", async ({ page }) => {
  await openShell(page);
  const status = page.locator("#rookieui-txt2img-status");
  const view = page.locator("#rookieui-pane-txt2img .rookieui-shell__status-view");
  await expect(status).toHaveText("Idle");
  await expect(view.locator(".rookieui-shell__chip")).toHaveText("Idle");

  // A sentence the boards do not draw stays as text.
  await page.locator("#rookieui-txt2img-clear").click();
  await expect(status).toHaveText("Cleared prompt fields");
  await expect(status).toHaveCSS("position", "static");
  await expect(view).toBeHidden();
});

test("layout: nothing with text is clipped at 980, 1180 and 1600px", async ({ page }) => {
  await openShell(page);
  for (const width of [980, 1180, 1600]) {
    await page.setViewportSize({ width, height: 1600 });
    for (const surface of ["txt2img", "img2img"]) {
      await page.locator(`#rookieui-tab-${surface}`).click();
      const clipped = await page
        .locator(`#rookieui-pane-${surface} :is(button, .rookieui-shell__field-label, .rookieui-shell__fold-summary, h3, h4)`)
        .evaluateAll((nodes) =>
          nodes
            .filter((node) => node.offsetParent && node.scrollWidth > node.clientWidth)
            .map((node) => node.id || node.textContent.trim()),
        );
      expect(clipped, `${surface} at ${width}px`).toEqual([]);
    }
  }
});

test("layout: references sit below the workspace, three to a row, and wrap", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-tab-img2img").click();
  const section = page.locator("#rookieui-img2img-reference-section");
  // Without an image-edit profile the section takes no space at all.
  await expect(section).toHaveCSS("display", "none");

  await page.locator("#rookieui-img2img-preset").selectOption("qwen_image_21_edit");
  await expect(page.locator("#rookieui-img2img-reference-card-10")).toBeVisible();
  const workspace = await box(page, "#rookieui-img2img-workspace-pane-generation .rookieui-shell__workspace-grid");
  const area = await section.boundingBox();
  expect(area.y).toBeGreaterThanOrEqual(workspace.y + workspace.height);
  near(area.width, workspace.width);

  const cards = [];
  for (const slot of [1, 2, 3, 4]) cards.push(await box(page, `#rookieui-img2img-reference-card-${slot}`));
  for (const card of cards.slice(1, 3)) {
    near(card.y, cards[0].y);
    near(card.width, cards[0].width);
  }
  expect(cards[3].y).toBeGreaterThan(cards[0].y);
  near(cards[3].x, cards[0].x);

  await page.setViewportSize({ width: 980, height: 1600 });
  const clipped = await section
    .locator("button")
    .evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.id));
  expect(clipped).toEqual([]);
});

test("layout: Tab goes from a slider to its number", async ({ page }) => {
  await openShell(page);
  await page.locator("#rookieui-steps-slider").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#rookieui-steps")).toBeFocused();

  // The mask editor builds its own rows.
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  const row = page.locator("#rookieui-pane-img2img .rookieui-shell__mask-editor-control").first();
  await row.locator(".rookieui-shell__slider").focus();
  await page.keyboard.press("Tab");
  await expect(row.locator(".rookieui-shell__input")).toBeFocused();
});

for (const { name, list, setup, panel } of TAB_LISTS) {
  test(`keyboard: ${name} tabs move by arrows, Home and End`, async ({ page }) => {
    await openShell(page);
    await setup?.(page);
    const tabList = page.locator(list);
    await expect(tabList).toHaveAttribute("role", "tablist");
    const tabs = tabList.locator('[role="tab"]');
    const last = (await tabs.count()) - 1;
    expect(last).toBeGreaterThan(0);

    async function expectSelected(index) {
      const tab = tabs.nth(index);
      await expect(tab).toBeFocused();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      await expect(tabList.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
      const controls = await tab.getAttribute("aria-controls");
      const shown = panel ? panel(index) : controls && `#${controls}`;
      if (shown) await expect(page.locator(shown)).toBeVisible();
    }

    await tabs.first().click();
    await tabs.first().press("ArrowRight");
    await expectSelected(1);
    await tabs.nth(1).press("ArrowLeft");
    await expectSelected(0);
    await tabs.first().press("ArrowLeft");
    await expectSelected(last);
    await tabs.nth(last).press("ArrowRight");
    await expectSelected(0);
    await tabs.first().press("End");
    await expectSelected(last);
    await tabs.nth(last).press("Home");
    await expectSelected(0);
  });
}

test("layout: a token is one line at 980px with room for its text", async ({ page }) => {
  await openShell(page);
  await page.setViewportSize({ width: 980, height: 1200 });
  await page.locator("#rookieui-prompt").fill("masterpiece, city skyline, cinematic lighting");
  await page.locator("#rookieui-txt2img-workbench-toggle").click();
  await page.locator("#rookieui-txt2img-workbench-capture").click();

  const row = page.locator("#rookieui-txt2img-workbench-section [data-pw-ui='token-chip']").first();
  const toggle = row.getByRole("switch", { name: "Enable" });
  const remove = row.getByRole("button", { name: "Delete" });
  // The actions and the switch show without hover or focus.
  await expect(toggle).toBeVisible();
  await expect(remove).toBeVisible();

  // The rows are rebuilt late (the automatic history capture), so the whole line is read in one pass in the page: a
  // second round trip can find that its node has just been replaced, and a replaced row overflows by 0.
  await expect(async () => {
    const line = await page.evaluate((selector) => {
      const row = document.querySelector(selector);
      // A missing node makes this read throw, so that nothing below can pass on an absent row.
      const box = (node) => node.getBoundingClientRect().toJSON();
      return {
        textBox: box(row.querySelector(".rookieui-shell__prompt-workbench-token-input")),
        toggleBox: box(row.querySelector("[role='switch'][aria-label='Enable']")),
        removeBox: box(row.querySelector("[data-action='delete']")),
        rowBox: box(row),
        overflow: row.scrollWidth - row.clientWidth,
      };
    }, "#rookieui-txt2img-workbench-section [data-pw-ui='token-chip']");
    const { textBox, toggleBox, removeBox, rowBox } = line;
    expect(textBox.width).toBeGreaterThanOrEqual(160);
    // One line: text, last action and switch overlap vertically, left to right.
    for (const item of [removeBox, toggleBox]) {
      expect(item.y).toBeLessThan(textBox.y + textBox.height);
      expect(item.y + item.height).toBeGreaterThan(textBox.y);
    }
    expect(removeBox.x).toBeGreaterThan(textBox.x + textBox.width - 1);
    expect(toggleBox.x).toBeGreaterThan(removeBox.x + removeBox.width - 1);
    expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
    expect(line.overflow).toBeLessThanOrEqual(0);
  }).toPass();
});
