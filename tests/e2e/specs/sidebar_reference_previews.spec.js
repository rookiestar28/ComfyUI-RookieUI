import { expect, test } from "@playwright/test";

const SECTION = "#rookieui-img2img-reference-section";
const card = (slot) => `#rookieui-img2img-reference-card-${slot}`;
const frame = (slot) => `${card(slot)} .rookieui-shell__reference-preview`;
const canvas = (slot) => `${frame(slot)} canvas`;

async function openReferences(page, theme = "light") {
  await page.emulateMedia({ colorScheme: theme });
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-preset").selectOption("qwen_image_21_edit");
  await expect(page.locator(card(10))).toBeVisible();
}

/** A PNG with one coloured half, made in the page. */
async function png(page, width, height, colour) {
  const dataUrl = await page.evaluate(([w, h, fill]) => {
    const node = document.createElement("canvas");
    node.width = w;
    node.height = h;
    const context = node.getContext("2d");
    context.fillStyle = fill;
    context.fillRect(0, 0, w, h);
    return node.toDataURL("image/png");
  }, [width, height, colour]);
  return { name: `${width}x${height}.png`, mimeType: "image/png", buffer: Buffer.from(dataUrl.split(",")[1], "base64") };
}

const fileInput = (slot) => (
  slot === 1 ? "#rookieui-img2img-image-file" : `#rookieui-img2img-reference-file-${slot}`
);

// IMPORTANT: one upload at a time. The pane starts a new read epoch per file and drops an earlier read that is still
// running, so uploads fired back to back lose pictures at random.
async function upload(page, slot, file) {
  await page.locator(fileInput(slot)).setInputFiles(file);
  await expect(page.locator(frame(slot))).toHaveAttribute("data-filled", "true");
}

const size = (page, slot) => page.locator(canvas(slot)).evaluate((node) => [node.width, node.height]);

for (const theme of ["light", "dark"]) {
  test(`references: three cards show their pictures whole in 160px frames (${theme})`, async ({ page }) => {
    await openReferences(page, theme);
    const shapes = [[800, 200], [200, 800], [400, 400]];
    for (const [index, [width, height]] of shapes.entries()) {
      await upload(page, index + 1, await png(page, width, height, "#456789"));
    }
    for (const [index, [width, height]] of shapes.entries()) {
      const slot = index + 1;
      await expect(page.locator(frame(slot))).toHaveAttribute("data-filled", "true");
      const outer = await page.locator(frame(slot)).boundingBox();
      const inner = await page.locator(canvas(slot)).boundingBox();
      expect(Math.round(outer.height)).toBe(160);
      expect(inner.width).toBeLessThanOrEqual(outer.width + 0.5);
      expect(inner.height).toBeLessThanOrEqual(160.5);
      // Not cropped: the shape of the picture is the shape of the canvas.
      expect(inner.width / inner.height).toBeCloseTo(width / height, 1);
      const [pixelWidth, pixelHeight] = await size(page, slot);
      expect(pixelWidth).toBeLessThanOrEqual(Math.ceil(outer.width * 2));
      expect(pixelHeight).toBeLessThanOrEqual(320);
      await expect(page.locator(canvas(slot))).toHaveAttribute("aria-label", `Reference ${slot}`);
      await expect(page.locator(canvas(slot))).toHaveCSS("outline-style", "solid");
    }
    await expect(page.locator(canvas(4))).toBeHidden();
    await expect(page.locator(`${frame(4)} svg`)).toBeVisible();
  });
}

test("references: ten cards are filled and a cleared card is empty again", async ({ page }) => {
  await openReferences(page);
  const file = await png(page, 1024, 768, "#678945");
  for (let slot = 1; slot <= 10; slot += 1) await upload(page, slot, file);
  for (let slot = 1; slot <= 10; slot += 1) {
    await expect(page.locator(frame(slot))).toHaveAttribute("data-filled", "true");
  }
  await page.locator("#rookieui-img2img-reference-clear-10").click();
  await expect(page.locator(frame(10))).not.toHaveAttribute("data-filled", "true");
  expect(await size(page, 10)).toEqual([0, 0]);
});

test("references: the two keys of a card stay on one line", async ({ page }) => {
  await openReferences(page);
  for (const slot of [2, 10]) {
    for (const action of ["upload", "clear"]) {
      const id = `#rookieui-img2img-reference-${action}-${slot}`;
      const shape = await page.locator(id).evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        return { lines: tops.size, overflow: node.scrollWidth - node.clientWidth };
      });
      expect(shape, id).toEqual({ lines: 1, overflow: 0 });
    }
  }
});

test("references: a model without references draws no preview", async ({ page }) => {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator("#rookieui-tab-img2img").click();
  // No frame fills here, so this case does not use upload().
  await page.locator(fileInput(1)).setInputFiles(await png(page, 512, 512, "#456789"));
  await expect(page.locator(SECTION)).toBeHidden();
  // A wrong draw would come one decode later; give it that time before reading the canvases.
  await page.waitForTimeout(500);
  const pixels = await page
    .locator(`${SECTION} .rookieui-shell__reference-preview canvas`)
    .evaluateAll((nodes) => nodes.map((node) => node.width + node.height));
  expect(pixels).toEqual(Array(10).fill(0));
});
