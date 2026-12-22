import { expect, test } from "@playwright/test";

// Feature panels: what the Units board asks of behaviour.

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7ZrY4AAAAASUVORK5CYII=", // pragma: allowlist secret
  "base64",
);

const UNIT = "#rookieui-txt2img-controlnet";

async function openUnit(page, query = "") {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto(`test-harness.html${query}`);
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator(`${UNIT}-section`).evaluate((node) => { node.open = true; });
}

const value = (page, id) => page.locator(`${UNIT}-${id}-0`).inputValue().then(Number);

// The centre of a thumb on a 0..1 range: 8px in from each end of the track.
async function thumb(page, at) {
  const box = await page.locator(`${UNIT}-panel-0 .rookieui-shell__controlnet-timestep-sliders`).boundingBox();
  return { x: box.x + 8 + (box.width - 16) * at, y: box.y + box.height / 2 };
}

async function drag(page, from, to) {
  // The unit lies below the viewport of this page, where the mouse does not reach.
  await page.locator(`${UNIT}-panel-0 .rookieui-shell__controlnet-timestep-sliders`).scrollIntoViewIfNeeded();
  const start = await thumb(page, from);
  const end = await thumb(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

test("timestep range: each thumb drags by itself, and both part again where they meet at an end", async ({ page }) => {
  await openUnit(page);
  await drag(page, 0, 0.25);
  await drag(page, 1, 0.75);
  expect(await value(page, "guidance-start")).toBeCloseTo(0.25, 1);
  expect(await value(page, "guidance-end")).toBeCloseTo(0.75, 1);

  // Both at 1: the start thumb is on top and leaves the end where it is.
  await drag(page, 0.75, 1);
  await drag(page, 0.25, 1);
  expect(await value(page, "guidance-start")).toBe(1);
  await drag(page, 1, 0.5);
  expect(await value(page, "guidance-start")).toBeCloseTo(0.5, 1);
  expect(await value(page, "guidance-end")).toBe(1);

  // Both at 0: the end thumb is on top and leaves the start where it is.
  await drag(page, 0.5, 0);
  await drag(page, 1, 0);
  expect(await value(page, "guidance-end")).toBe(0);
  await drag(page, 0, 0.5);
  expect(await value(page, "guidance-end")).toBeCloseTo(0.5, 1);
  expect(await value(page, "guidance-start")).toBe(0);
});

test("timestep range: the keys move a thumb, start stays at or below end, the numbers read as a range", async ({ page }) => {
  await openUnit(page);
  const start = page.locator(`${UNIT}-guidance-start-slider-0`);
  await expect(page.locator(`${UNIT}-guidance-start-0`)).toHaveValue("0.00");
  await expect(page.locator(`${UNIT}-guidance-end-0`)).toHaveValue("1.00");
  await start.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(`${UNIT}-guidance-start-0`)).toHaveValue("0.01");
  await page.keyboard.press("Tab");
  await expect(page.locator(`${UNIT}-guidance-end-slider-0`)).toBeFocused();
  await page.keyboard.press("Home");
  expect(await value(page, "guidance-end")).toBe(0);
  expect(await value(page, "guidance-start")).toBe(0);
});

test("Processor Res: slider and box stay in step, and the payload takes what either sets", async ({ page }) => {
  await openUnit(page);
  await page.locator(`${UNIT}-module-0`).selectOption("canny");
  const slider = page.locator(`${UNIT}-processor-res-slider-0`);
  const box = page.locator(`${UNIT}-processor-res-0`);
  const sent = async () => JSON.parse(await page.locator("#rookieui-controlnet-units").inputValue())[0].processor_res;
  await slider.fill("1024");
  await expect(box).toHaveValue("1024");
  expect(await sent()).toBe(1024);
  await box.fill("768");
  await expect(slider).toHaveValue("768");
  expect(await sent()).toBe(768);
});

test("with a generated preview each caption is one row and both wells are level, 180px high", async ({ page }) => {
  await openUnit(page, "?runtimeApiFetch=1");
  await page
    .locator(`${UNIT}-preview-image-upload-0`)
    .setInputFiles({ name: "source.png", mimeType: "image/png", buffer: PNG_1PX });
  await page.locator(`${UNIT}-allow-preview-0`).check();
  await page.locator(`${UNIT}-module-0`).selectOption("depth");
  await page.locator(`${UNIT}-run-preprocessor-0`).click();
  const lane = page.locator(`${UNIT}-preview-generated-lane-0`);
  await expect(lane).toBeVisible();

  const captions = page.locator(`${UNIT}-panel-0 .rookieui-shell__controlnet-caption`);
  await expect(captions).toHaveCount(2);
  for (const caption of await captions.all()) {
    expect((await caption.boundingBox()).height).toBeCloseTo(28, 0);
  }
  const source = await page.locator(`${UNIT}-preview-stage-0`).boundingBox();
  const generated = await lane.boundingBox();
  expect(generated.y).toBeCloseTo(source.y, 0);
  expect(source.height).toBeCloseTo(180, 0);
  expect(generated.height).toBeCloseTo(180, 0);
  await expect(captions.nth(1).locator(`${UNIT}-preview-fullscreen-action-0`)).toBeVisible();
});

test("preview keys stand above the pictures and go with the canvas into fullscreen", async ({ page }) => {
  await openUnit(page);
  const caption = page.locator(`${UNIT}-panel-0 .rookieui-shell__controlnet-caption`).first();
  const stage = page.locator(`${UNIT}-preview-stage-0`);
  const fullscreen = page.locator(`${UNIT}-preview-fullscreen-action-0`);
  await expect(caption).toContainText("Source");
  await expect(caption.locator(`${UNIT}-preview-upload-action-0`)).toBeVisible();
  // No generated picture yet: the Preview pane is not drawn and its key stands with the others.
  await expect(page.locator(`${UNIT}-preview-generated-lane-0`)).toBeHidden();
  await expect(caption.locator(`${UNIT}-preview-fullscreen-action-0`)).toBeVisible();

  await page
    .locator(`${UNIT}-preview-image-upload-0`)
    .setInputFiles({ name: "source.png", mimeType: "image/png", buffer: PNG_1PX });
  await expect(page.locator(`${UNIT}-preview-image-0`)).toBeVisible();
  const sliders = page.locator(`${UNIT}-source-0-brush-controls`);
  const brush = page.locator(`${UNIT}-source-0-brush-toggle`);
  // Loading a picture turns the brush on: the sliders stand under both wells.
  await expect(sliders).toBeVisible();
  const wells = await page.locator(`${UNIT}-preview-dual-pane-0`).boundingBox();
  expect((await sliders.boundingBox()).y).toBeGreaterThanOrEqual(wells.y + wells.height - 1);
  // With the mouse: nothing of the unit may lie over the row under the wells.
  let choosers = 0;
  page.on("filechooser", () => { choosers += 1; });
  const width = page.locator(`${UNIT}-source-0-brush-width`);
  await width.scrollIntoViewIfNeeded();
  const track = await width.boundingBox();
  await page.mouse.click(track.x + track.width * 0.8, track.y + track.height / 2);
  await expect(width).not.toHaveValue("25");
  expect(choosers).toBe(0);
  await brush.click();
  await expect(sliders).toBeHidden();

  await fullscreen.click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await expect(stage.locator(`${UNIT}-preview-fullscreen-action-0`)).toHaveCount(1);
  await expect(stage.locator(`${UNIT}-preview-undo-action-0`)).toHaveCount(1);
  await stage.hover();
  await brush.click();
  await expect(sliders).toBeVisible();
  await expect(stage.locator(`${UNIT}-source-0-brush-controls`)).toHaveCount(1);
  await stage.hover();
  await fullscreen.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await expect(caption.locator(`${UNIT}-preview-fullscreen-action-0`)).toHaveCount(1);
  await expect(caption.locator(`${UNIT}-preview-undo-action-0`)).toHaveCount(1);
});

const AD = "#rookieui-txt2img-adetailer";
const AD_IMG2IMG = "#rookieui-img2img-adetailer";

async function openADetailer(page, surface = "txt2img") {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  if (surface === "img2img") await page.locator("#rookieui-tab-img2img").click();
  await page.locator(`#rookieui-${surface}-adetailer-section`).evaluate((node) => { node.open = true; });
}

const adetailerUnit = async (page) => JSON.parse(await page.locator("#rookieui-adetailer").inputValue()).units[0];

test("ADetailer: a separate field shows with its switch, keeps its value and arrives with an import", async ({ page }) => {
  await openADetailer(page);
  const steps = page.locator(`${AD}-steps-0`);
  const useSteps = page.locator(`${AD}-use-steps-0`);
  await expect(steps).toBeHidden();
  await useSteps.check();
  await expect(steps).toBeVisible();
  await steps.fill("41");
  await useSteps.uncheck();
  await expect(steps).toBeHidden();
  expect((await adetailerUnit(page)).steps).toBe(41);
  await useSteps.check();
  await expect(steps).toHaveValue("41");

  // A stored payload brings its switches and their fields with it.
  await page.locator("#rookieui-adetailer").evaluate((input) => {
    const payload = JSON.parse(input.value);
    Object.assign(payload.units[0], { use_steps: false, use_vae: true, use_inpaint_size: true, inpaint_width: 768 });
    input.value = JSON.stringify(payload);
    input.dispatchEvent(new Event("rookieui:state-restored"));
  });
  await expect(steps).toBeHidden();
  await expect(page.locator(`${AD}-vae-name-0`)).toBeVisible();
  await expect(page.locator(`${AD}-inpaint-width-0`)).toHaveValue("768");
});

test("ADetailer: Skip img2img stands beside the tab's own switch and keeps its state across the tabs", async ({ page }) => {
  await openADetailer(page, "img2img");
  const skip = page.locator(`${AD_IMG2IMG}-skip-img2img`);
  const first = page.locator(`${AD_IMG2IMG}-unit-enabled-field-0`);
  const skipBox = await page.locator(`${AD_IMG2IMG}-skip-img2img-field`).boundingBox();
  expect((await first.boundingBox()).y).toBeCloseTo(skipBox.y, 0);
  // On Img2Img it starts checked; only a change away from that shows that a tab does not reset it.
  await expect(skip).toBeChecked();
  await skip.uncheck();
  for (const index of [1, 2, 3, 0]) {
    await page.locator(`${AD_IMG2IMG}-tab-${index}`).click();
    await expect(page.locator(`${AD_IMG2IMG}-unit-enabled-field-${index}`)).toBeVisible();
    await expect(page.locator(`${AD_IMG2IMG}-unit-enabled-field-${(index + 1) % 4}`)).toBeHidden();
    await expect(skip).not.toBeChecked();
  }
  expect(JSON.parse(await page.locator("#rookieui-img2img-adetailer").inputValue()).skip_img2img).toBe(false);
});

const WB = "#rookieui-txt2img-workbench";
const WEIGHT = ".rookieui-shell__prompt-workbench-token-weight-value";

// The pane is redrawn a second time 180ms after an edit, when the state has been saved.
const redrawnOnSave = (page) => page.waitForTimeout(500);

async function openWorkbench(page, prompt = "red mug, white table, soft light") {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto("test-harness.html");
  await page.locator("#rookieui-prompt").fill(prompt);
  await page.locator(`${WB}-toggle`).click();
  await expect(page.locator(`${WB}-body`)).toBeVisible();
  await page.locator(`${WB}-capture`).click();
  await expect(page.locator(`${WB}-token-select-2`)).toBeVisible();
}

test("Workbench: a weight key keeps the focus while its row is redrawn, and the number follows", async ({ page }) => {
  await openWorkbench(page);
  const up = page.locator(`${WB}-token-weight-up-0`);
  const weight = page.locator(`${WB}-token-list ${WEIGHT}`).first();
  await expect(weight).toHaveText("1.0");
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(weight).toHaveText("1.1");
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(weight).toHaveText("1.2");
  await expect(up).toBeFocused();
  await redrawnOnSave(page);
  await expect(up).toBeFocused();
});

test("Workbench: Up takes the focus along with its token", async ({ page }) => {
  await openWorkbench(page);
  await page.locator(`${WB}-token-up-2`).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(`${WB}-token-up-1`)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(`${WB}-token-up-0`)).toBeFocused();
  await expect(page.locator("#rookieui-prompt")).toHaveValue("soft light, red mug, white table");
});

test("Workbench: Tab follows the row, from its checkbox to its switch", async ({ page }) => {
  await openWorkbench(page);
  await page.locator(`${WB}-token-select-0`).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(`${WB}-token-list .rookieui-shell__prompt-workbench-token-input`).first()).toBeFocused();
  const order = [
    "weight-down", "weight-up", "up", "down", "copy", "favorite",
    "translate", "translation-blacklist", "blacklist", "delete", "toggle",
  ];
  for (const key of order) {
    await page.keyboard.press("Tab");
    await expect(page.locator(`${WB}-token-${key}-0`)).toBeFocused();
  }
});

test("Workbench: translation stands under the tokens, and there is no second row of the toolbar keys", async ({ page }) => {
  await openWorkbench(page);
  const section = page.locator(`${WB}-section`);
  await expect(section.locator("[data-pw-ui='secondary-entrypoints']")).toBeHidden();
  await expect(section.locator("[data-pw-ui='selection-batch-toolbar']")).toBeHidden();
  // The Workbench redraws these nodes late (the automatic history capture), so each comparison reads both sides in one
  // pass in the page: a second round trip can find that its node has just been replaced.
  const readLayout = () => page.evaluate(([listSelector, providerSelector, toolbarSelector]) => {
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const toolbarNode = document.querySelector(toolbarSelector);
    return {
      listBottom: rect(listSelector)?.bottom,
      providerTop: rect(providerSelector)?.y,
      toolbarTop: toolbarNode?.getBoundingClientRect().y,
      toolbarPosition: toolbarNode ? getComputedStyle(toolbarNode).position : null,
    };
  }, [`${WB}-token-list`, `${WB}-translation-provider`, `${WB}-section [data-pw-ui='selection-batch-toolbar']`]);
  await expect(async () => {
    const layout = await readLayout();
    expect(layout.providerTop).toBeGreaterThan(layout.listBottom);
  }).toPass();

  await page.locator(`${WB}-token-select-0`).check();
  const toolbar = section.locator("[data-pw-ui='selection-batch-toolbar']");
  await expect(toolbar).toBeVisible();
  // Stuck to the top it would lie over the rows below while the page scrolls.
  await expect(async () => {
    const layout = await readLayout();
    expect(layout.toolbarPosition).not.toBe("sticky");
    expect(layout.toolbarTop).toBeGreaterThan(layout.listBottom - 1);
  }).toPass();
});

test("Workbench: a weight is shown by its number, not by a tint", async ({ page }) => {
  await openWorkbench(page, "(red mug:1.2), white table, <lora:detail:0.8>");
  // The list is redrawn late (the automatic history capture), so the three plates are read in one pass in the page: a
  // node that has just been replaced reads as empty strings, which compare as equal.
  await expect(async () => {
    const plates = await page.evaluate(
      (selector) =>
        [...document.querySelectorAll(selector)].map((node) => {
          const style = getComputedStyle(node);
          return [style.backgroundColor, style.borderTopColor];
        }),
      `${WB}-token-list [data-pw-ui='token-chip']`,
    );
    expect(plates).toHaveLength(3);
    const [weighted, plain, lora] = plates;
    expect(weighted).toEqual(plain);
    expect(lora).not.toEqual(plain);
  }).toPass();
});

test("Workbench: after Delete the focus stays among the keys", async ({ page }) => {
  await openWorkbench(page);
  const remove = (index) => page.locator(`${WB}-token-delete-${index}`);
  // The last token, twice; then the only one.
  await remove(2).focus();
  await page.keyboard.press("Enter");
  await expect(remove(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(remove(0)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(`${WB}-token-add`)).toBeFocused();
  // Typed before the second redraw, and still there after it.
  await page.keyboard.type("soft light");
  await redrawnOnSave(page);
  await expect(page.locator(`${WB}-token-add`)).toBeFocused();
  await expect(page.locator(`${WB}-token-add`)).toHaveValue("soft light");
});

// In the window where the page was scrolled to, with nothing lying over its middle.
async function expectOnTop(popup) {
  await expect(popup).toBeVisible();
  await expect(popup).toBeInViewport();
  expect(
    await popup.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }),
  ).toBe(true);
}

const scrollToMiddle = (locator) => locator.evaluate((node) => node.scrollIntoView({ block: "center" }));

test("Workbench: the language selector and the settings box open in the window, on top", async ({ page }) => {
  await openWorkbench(page);
  await page.setViewportSize({ width: 980, height: 800 });
  const section = page.locator(`${WB}-section`);
  const language = section.locator("[data-pw-ui='inline-language']");
  await scrollToMiddle(language);
  await language.click();
  await expectOnTop(section.locator("[data-pw-ui='language-selector-popover']"));
  await language.click();
  await section.locator("[data-pw-ui='inline-settings-anchor']").hover();
  await expectOnTop(section.locator("[data-pw-ui='inline-settings-hoverbox']"));
});

const XYZ = "#rookieui-txt2img-xyz-plot";

async function openXyz(page) {
  await page.setViewportSize({ width: 980, height: 800 });
  await page.goto("test-harness.html");
  await page.locator(`${XYZ}-section > summary`).click();
}

test("XYZ Plot: a choice list opens in the window, on top", async ({ page }) => {
  await openXyz(page);
  await page.locator(`${XYZ}-axis-z-select`).selectOption("checkpoint_name");
  const summary = page.locator(`${XYZ}-axis-z-values-summary`);
  await scrollToMiddle(summary);
  await summary.click();
  await expectOnTop(page.locator(`${XYZ}-axis-z-values-multiselect .rookieui-shell__xyz-plot-choice-panel`));
});

test("XYZ Plot: the session shows a status chip, a bar of finished cells, the counts and then the id", async ({ page }) => {
  await openXyz(page);
  const section = page.locator(`${XYZ}-section`);
  const bar = section.locator("progress");
  await expect(bar).toBeHidden();
  await page.locator(`${XYZ}-axis-x-values`).fill("20, 28, 36");
  await page.locator(`${XYZ}-run`).click();
  const status = page.locator(`${XYZ}-session-status`);
  await expect(status).toHaveText("Status: running");
  await expect(status).toHaveAttribute("data-status", "in_progress");
  await expect(section.locator("summary .rookieui-shell__fold-summary")).toHaveText("Running");
  await expect(bar).toBeVisible();
  const counts = await page.locator(`${XYZ}-session-summary`).boundingBox();
  expect((await bar.boundingBox()).y).toBeLessThan(counts.y);
  const id = await section.getByText(/^Session: /).boundingBox();
  expect(id.y).toBeGreaterThan(counts.y);

  // The full-screen key is level with the title of Results.
  const fullscreen = page.locator(`${XYZ}-preview-fullscreen`);
  const key = await fullscreen.boundingBox();
  const title = await section.getByRole("heading", { name: "Results" }).boundingBox();
  expect(key.y + key.height / 2).toBeCloseTo(title.y + title.height / 2, -1);

  // The viewer's messages go elsewhere: the chip and the header keep the session's word.
  await page.locator(`${XYZ}-refresh`).click();
  await expect(page.locator(`${XYZ}-main-grid-preview img`)).toBeVisible();
  await expect(status).toHaveText("Status: completed");
  await fullscreen.click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await fullscreen.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await expect(status).toHaveText("Status: completed");
});

test("XYZ Plot: the columns span the panel, and the text-input switch is a row over both", async ({ page }) => {
  await openXyz(page);
  const section = page.locator(`${XYZ}-section`);
  expect((await section.locator(".rookieui-shell__xyz-plot-body").boundingBox()).width).toBeCloseTo(948, -1);
  const options = await section.locator(".rookieui-shell__xyz-plot-options").boundingBox();
  const textInputs = await page.locator(`${XYZ}-csv-mode`).boundingBox();
  expect(textInputs.x + textInputs.width).toBeCloseTo(options.x + options.width, -1);
});

test("Control Mode and Resize Mode are selects, and the control type keys keep their arrows", async ({ page }) => {
  await openUnit(page);
  await expect(page.getByRole("combobox", { name: "Control Mode" }).first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Resize Mode" }).first()).toBeVisible();
  const all = page.locator(`${UNIT}-control-type-0-all`);
  await all.focus();
  await page.keyboard.press("ArrowRight");
  await expect(all).not.toBeChecked();
});

async function openExtras(page) {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator("#rookieui-tab-extras").click();
  await expect(page.locator("#rookieui-pane-extras")).toBeVisible();
}

const PANE = "#rookieui-pane-extras";

test("Extras: one source card, Hires. fix in view, the rail beside it", async ({ page }) => {
  await openExtras(page);
  const source = page.locator("#rookieui-extras-source");
  await expect(source.locator(".rookieui-shell__subtabs--mode > button")).toHaveCount(2);
  await expect(source.locator("#rookieui-extras-single-pane")).toBeVisible();

  // Hires. fix is a switch row with its fields in view, without a fold.
  await expect(page.getByRole("switch", { name: "Hires. fix" })).toBeChecked();
  await expect(page.locator("#rookieui-extras-scale-mode")).toBeVisible();
  await expect(page.locator(`${PANE} details`)).toHaveCount(0);

  // A card's title, and the rule before Color Correction, keep 12px from their neighbours.
  const gap = (above, below) => above.boundingBox().then(async (top) => (await below.boundingBox()).y - top.y - top.height);
  const title = (name) => page.locator(PANE).getByRole("heading", { name });
  const hires = page.locator("#rookieui-extras-hires-controls");
  const rule = page.locator(`${PANE} .rookieui-shell__card > .rookieui-shell__rows > .rookieui-shell__divider`);
  expect(await gap(title("Postprocessing"), hires)).toBeCloseTo(12, 0);
  expect(await gap(hires, rule)).toBeCloseTo(12, 0);
  expect(await gap(title("Preview"), page.locator(`${PANE} .rookieui-shell__preview-surface`))).toBeCloseTo(12, 0);

  const rail = page.locator(`${PANE} .rookieui-shell__action-rail`);
  const [sourceBox, railBox, generate] = await Promise.all(
    [source, rail, page.locator("#rookieui-extras-submit")].map((node) => node.boundingBox()),
  );
  expect(railBox.width).toBeCloseTo(420, 0);
  expect(Math.abs(sourceBox.y - railBox.y)).toBeLessThanOrEqual(2);
  expect(generate.height).toBeCloseTo(80, 0);

  // Both rows of tiles share their width evenly.
  for (const row of [".rookieui-shell__mini-actions", ".rookieui-shell__preview-toolbar"]) {
    const widths = await page.locator(`${PANE} ${row} > button`).evaluateAll((keys) =>
      keys.map((key) => Math.round(key.getBoundingClientRect().width)));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  }
});

test("Extras: the chosen image shows above the drop zone, and a run marks the status and the size", async ({ page }) => {
  await openExtras(page);
  const picture = page.locator("#rookieui-extras-source-image");
  await expect(picture).toBeHidden();
  await page.setInputFiles("#rookieui-extras-single-file", { name: "extras.png", mimeType: "image/png", buffer: PNG_1PX });
  await expect(picture).toBeVisible();
  const zone = await page.locator("#rookieui-extras-single-dropzone").boundingBox();
  const shown = await picture.boundingBox();
  expect(shown.height).toBeCloseTo(300, 0);
  expect(shown.y + shown.height).toBeLessThanOrEqual(zone.y);

  const status = page.locator("#rookieui-extras-status");
  const row = page.locator(`${PANE} .rookieui-shell__extras-result`);
  const chip = row.locator(".rookieui-shell__chip");
  await expect(chip).toHaveText("Idle");
  await page.locator("#rookieui-extras-submit").click();
  await expect(status).toContainText("Generated 1 extras output");
  await expect(chip).toHaveText("Completed");
  await expect(chip).toHaveAttribute("data-status", "warning");
  await expect(row.locator(".rookieui-shell__status-caption")).toHaveText([/PIL Lanczos fallback/, "gfpgan: unavailable"]);
  await expect(row.locator(".rookieui-shell__extras-result-size")).toHaveText("1 × 1");
  await expect(page.locator("#rookieui-extras-preview-fullscreen")).toBeEnabled();

  // A hand-over is no run status: it stays as text.
  await page.locator("#rookieui-extras-generate-open-queue").click();
  await expect(status).toHaveText("Opened queue history");
  await expect(status).not.toHaveClass(/--drawn/);
  await expect(chip).toHaveCount(0);
});

const INSPECT = "#rookieui-pane-pnginfo";

async function openPngInfo(page, query = "") {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto(`test-harness.html${query}`);
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator("#rookieui-tab-pnginfo").click();
  await expect(page.locator(INSPECT)).toBeVisible();
}

const load = (page) =>
  page.setInputFiles("#rookieui-pnginfo-image-file", { name: "info.png", mimeType: "image/png", buffer: PNG_1PX });

test("PNG Info: one inspector card beside the summary, before anything is loaded", async ({ page }) => {
  await openPngInfo(page);
  const columns = page.locator(`${INSPECT} .rookieui-shell__workspace-column`);
  const [left, right] = await Promise.all([columns.nth(0).boundingBox(), columns.nth(1).boundingBox()]);
  expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
  const card = columns.nth(0).locator(".rookieui-shell__card");
  await expect(card.locator("#rookieui-pnginfo-preview, #rookieui-pnginfo-dropzone, #rookieui-pnginfo-status")).toHaveCount(3);
  await expect(card.locator("#rookieui-pnginfo-apply-rail > button")).toHaveText(["Apply to Img2Img", "Apply to Txt2Img"]);
  expect((await page.locator("#rookieui-pnginfo-preview").boundingBox()).height).toBeCloseTo(480, 0);
  await expect(page.locator(`${INSPECT} .rookieui-shell__pnginfo-summary-text`)).toBeVisible();
  await expect(page.locator(`${INSPECT} .rookieui-shell__pnginfo-raw`)).toBeHidden();
  await expect(page.locator(`${INSPECT} .rookieui-shell__pnginfo-source`)).toBeHidden();
  await expect(page.locator("#rookieui-pnginfo-metadata > .rookieui-shell__divider")).toBeHidden();
  // The status line has no message yet, and the empty plate grid takes no gap.
  await expect(page.locator("#rookieui-pnginfo-status")).toBeHidden();
  await expect(page.locator("#rookieui-pnginfo-cards")).toBeHidden();
  await expect(page.getByRole("button", { name: "Copy Prompt", exact: true })).toBeDisabled();
});

test("PNG Info: plates in the board's order, Model over both columns, the raw text folded", async ({ page }) => {
  await openPngInfo(page);
  await load(page);
  await expect(page.locator("#rookieui-pnginfo-status")).toContainText("Ready to apply txt2img fields");
  await expect(page.locator(`${INSPECT} .rookieui-shell__pnginfo-source`)).toHaveText("A1111");
  const plates = page.locator("#rookieui-pnginfo-cards > article");
  await expect(plates.locator(".rookieui-shell__pnginfo-card-label")).toHaveText(
    ["Source", "Steps", "Sampler", "Schedule Type", "CFG Scale", "Seed", "Model", "VAE"],
  );
  const grid = await page.locator("#rookieui-pnginfo-cards").boundingBox();
  const model = await plates.filter({ hasText: "realvisxl" }).boundingBox();
  expect(Math.abs(model.width - grid.width)).toBeLessThanOrEqual(1);

  const raw = page.locator(`${INSPECT} .rookieui-shell__pnginfo-raw`);
  await expect(raw).toBeVisible();
  await expect(raw.locator(".rookieui-shell__pnginfo-summary-text")).toBeHidden();
  await raw.locator("summary").click();
  await expect(raw.locator(".rookieui-shell__pnginfo-summary-text")).toHaveText("e2e imported prompt");

  await expect(page.locator("#rookieui-pnginfo-unsupported > li")).toHaveText(["ENSD"]);
  await expect(page.locator("#rookieui-pnginfo-metadata > .rookieui-shell__divider")).toBeVisible();
  await expect(page.locator("#rookieui-pnginfo-warnings")).toBeHidden();
  await expect(page.getByRole("button", { name: "Copy Prompt", exact: true })).toBeEnabled();
  await expect(page.locator("#rookieui-pnginfo-preview-fullscreen")).toBeEnabled();
});

test("PNG Info: a warning is a notice with its sign, and without raw text the waiting sentence stays", async ({ page }) => {
  await openPngInfo(page, "?mossPng=1");
  await load(page);
  const notice = page.locator("#rookieui-pnginfo-warnings > li");
  await expect(notice).toHaveText(["MOSS Image img2img transfer is unavailable."]);
  await expect(notice.locator("svg")).toHaveCount(1);
  await expect(page.locator(`${INSPECT} .rookieui-shell__pnginfo-raw`)).toBeHidden();
  await expect(page.locator(`${INSPECT} .rookieui-shell__pnginfo-summary-text`)).toBeVisible();
});

test("Queue: the count beside the title, and one plate per job with its chip, id and keys", async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 1200 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator("#rookieui-tab-queue").click();
  const count = page.locator("#rookieui-queue-remaining");
  await expect(count).toHaveText("Queue remaining: 1");
  const [title, remaining] = await Promise.all(
    [page.getByRole("heading", { name: "Queue and History" }), count].map((node) => node.boundingBox()),
  );
  expect(Math.abs(title.y + title.height / 2 - remaining.y - remaining.height / 2)).toBeLessThanOrEqual(2);

  const row = page.locator("#rookieui-queue-list > li").first();
  await expect(row.locator(".rookieui-shell__chip")).toHaveAttribute("data-status", "completed");
  await expect(row).toContainText("completed prompt-history");
  const plate = await row.boundingBox();
  const inpaint = await page.locator("#rookieui-reuse-inpaint-0").boundingBox();
  const img2img = await page.locator("#rookieui-reuse-img2img-0").boundingBox();
  // The keys end 12px inside the plate, and each keeps the width of its words, 12px from the other.
  expect(Math.abs(plate.x + plate.width - 12 - inpaint.x - inpaint.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(inpaint.x - img2img.x - img2img.width - 12)).toBeLessThanOrEqual(1);
  expect(img2img.width).toBeGreaterThan(inpaint.width);

  // The status line stands under the list, and only once it has a message.
  const status = page.locator("#rookieui-queue-status");
  await expect(status).toBeHidden();
  await page.locator("#rookieui-reuse-img2img-0").click();
  await expect(status).toContainText("Applied history-image.png to img2img");
  const list = await page.locator("#rookieui-queue-list").boundingBox();
  expect((await status.boundingBox()).y).toBeGreaterThanOrEqual(list.y + list.height);
});

test("MOSS Layout: the editor keeps its four columns, the long fields across them", async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 1600 });
  await page.goto("test-harness.html");
  await page.locator("#rookieui-preset").selectOption("moss_image_sft");
  await page.locator("#rookieui-moss-layout-enabled").check();
  await page.locator("#rookieui-moss-layout-add").click();
  const box = page.locator("[data-layout-row]").first();
  const [whole, caption, y0, x0] = await Promise.all(
    [box, ...["caption", "y0", "x0"].map((name) => box.locator(`[data-layout-field="${name}"]`))]
      .map((node) => node.boundingBox()),
  );
  expect(caption.width).toBeGreaterThan(whole.width - 30);
  expect(Math.abs(y0.y - x0.y)).toBeLessThanOrEqual(1);
});

// An on/off setting of a panel is a switch at the right of its words, and the words change it too.
async function expectSwitchAfterWords(words, input) {
  await expect(input).toHaveAttribute("role", "switch");
  // The Workbench rebuilds its rows when a save returns; a box read from a replaced row is null.
  await expect(async () => {
    const [wordsBox, inputBox] = [await words.boundingBox(), await input.boundingBox()];
    expect(inputBox.x).toBeGreaterThanOrEqual(wordsBox.x + wordsBox.width);
  }).toPass({ timeout: 5000 });
  const before = await input.isChecked();
  await words.click();
  await expect(input).toBeChecked({ checked: !before });
}

test("Workbench: a format rule and a preference are switches after their words", async ({ page }) => {
  await openWorkbench(page);
  await page.locator(`${WB}-panel-format`).click();
  for (const name of ["Trim outer whitespace", "Show favorites panel"]) {
    const row = page.locator(`${WB}-format-pane .rookieui-shell__prompt-workbench-rule--switch`, { hasText: name });
    await expectSwitchAfterWords(row.locator(".rookieui-shell__prompt-workbench-rule-label"), row.locator("input"));
  }
});

test("Layout guidance is a switch at the end of its row", async ({ page }) => {
  await page.goto("test-harness.html");
  await page.locator("#rookieui-preset").selectOption("moss_image_sft");
  const row = page.locator("#rookieui-moss-layout > label");
  const input = page.locator("#rookieui-moss-layout-enabled");
  await expect(input).toHaveAttribute("role", "switch");
  const [rowBox, inputBox] = [await row.boundingBox(), await input.boundingBox()];
  // The words are a text node at the left of the row; the switch ends the row.
  expect(Math.abs(rowBox.x + rowBox.width - inputBox.x - inputBox.width)).toBeLessThanOrEqual(1);
  await row.click({ position: { x: 8, y: rowBox.height / 2 } });
  await expect(input).toBeChecked();
});

test("Img2Img: the Batch Upload drop zone is one row, 56px high", async ({ page }) => {
  await page.goto("test-harness.html");
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-generation-mode-batch").click();
  const zone = page.locator("#rookieui-img2img-batch-dropzone");
  const [zoneBox, iconBox, textBox] = await Promise.all(
    [zone, zone.locator(".rookieui-shell__dropzone-icon"), zone.locator(".rookieui-shell__dropzone-text")]
      .map((node) => node.boundingBox()),
  );
  expect(Math.abs(zoneBox.height - 56)).toBeLessThanOrEqual(1);
  expect(Math.abs(iconBox.y + iconBox.height / 2 - (textBox.y + textBox.height / 2))).toBeLessThanOrEqual(1);
  expect(textBox.x).toBeGreaterThanOrEqual(iconBox.x + iconBox.width);
});
