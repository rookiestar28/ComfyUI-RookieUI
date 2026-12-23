const { test, expect } = require("@playwright/test");

const EDITOR = "#rookieui-img2img-mask-editor";
const CANVAS = `${EDITOR} .rookieui-shell__mask-editor-canvas`;
// A colour of its own, so that the picture, black, white and the tint cannot be mistaken for one another.
const SOURCE = [40, 120, 80];
// The painted area of the Img2Img board: #b49aff at half strength over the picture.
const TINT = [180, 154, 255];
const TINTED = SOURCE.map((value, channel) => (value + TINT[channel]) / 2);
// Where the screenshot is read, as fractions of the canvas: the left half stays unpainted, the right gets a stroke.
const BARE = [0.25, 0.5];
const PAINTED = [0.75, 0.5];

async function openEditorWithPicture(page) {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference", forcedColors: "none" });
  await page.goto("test-harness.html");
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  const picture = await page.evaluate((source) => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    context.fillStyle = `rgb(${source.join(",")})`;
    context.fillRect(0, 0, 256, 256);
    return canvas.toDataURL("image/png").split(",")[1];
  }, SOURCE);
  await page.locator("#rookieui-img2img-image-file").setInputFiles({
    name: "plain.png",
    mimeType: "image/png",
    buffer: Buffer.from(picture, "base64"),
  });
  await expect(page.locator(`${EDITOR}-status`)).toHaveText("Source image ready for mask drawing.");
}

// Centred, so that neither the fold nor the title bar over the panel lies on the canvas.
async function centre(page) {
  await page.locator(CANVAS).evaluate((node) => node.scrollIntoView({ block: "center" }));
}

async function stroke(page, fraction) {
  await centre(page);
  const box = await page.locator(CANVAS).boundingBox();
  const x = box.x + box.width * fraction;
  await page.mouse.move(x, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(0, 0);
}

// What the user sees at the two places: read from a screenshot, not from the canvas.
async function seen(page) {
  await centre(page);
  const shot = (await page.locator(CANVAS).screenshot()).toString("base64");
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const copy = document.createElement("canvas");
      copy.width = image.width;
      copy.height = image.height;
      const context = copy.getContext("2d");
      context.drawImage(image, 0, 0);
      return points.map(([x, y]) =>
        Array.from(context.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data.slice(0, 3)),
      );
    },
    { data: shot, points: [BARE, PAINTED] },
  );
}

function expectClose(actual, expected, tolerance) {
  const off = actual.map((value, channel) => Math.abs(value - expected[channel]));
  expect(Math.max(...off), `${actual} against ${expected}`).toBeLessThanOrEqual(tolerance);
}

test("the picture shows where nothing is painted, and the painted area is a violet tint", async ({ page }) => {
  await openEditorWithPicture(page);
  await stroke(page, PAINTED[0]);

  let [bare, painted] = await seen(page);
  expectClose(bare, SOURCE, 2);
  expectClose(painted, TINTED, 4);

  await page.locator(`${EDITOR}-invert`).click();
  [bare, painted] = await seen(page);
  expectClose(bare, TINTED, 4);
  expectClose(painted, SOURCE, 2);
});

test("the applied mask stays black and white under the tint", async ({ page }) => {
  await openEditorWithPicture(page);
  await stroke(page, PAINTED[0]);
  await page.locator(`${EDITOR}-apply`).click();
  // The field that holds the applied mask is not in the page: it is read where it arrives, in the request.
  await page.locator("#rookieui-img2img-submit").click();
  await expect.poll(() => page.evaluate(() => window.__ROOKIEUI_E2E_REQUESTS__.img2img.length)).toBe(1);

  const mask = await page.evaluate(
    async ({ points }) => {
      const image = new Image();
      image.src = window.__ROOKIEUI_E2E_REQUESTS__.img2img[0].mask_data;
      await image.decode();
      const copy = document.createElement("canvas");
      copy.width = image.width;
      copy.height = image.height;
      const context = copy.getContext("2d");
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, image.width, image.height).data;
      let coloured = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index] !== data[index + 1] || data[index] !== data[index + 2] || data[index + 3] !== 255) coloured += 1;
      }
      const at = points.map(([x, y]) => data[(Math.floor(y * image.height) * image.width + Math.floor(x * image.width)) * 4]);
      return { coloured, at };
    },
    { points: [BARE, PAINTED] },
  );

  expect(mask).toEqual({ coloured: 0, at: [0, 255] });
});

test("in forced colours the mask keeps its plain face", async ({ page }) => {
  await openEditorWithPicture(page);
  await page.emulateMedia({ forcedColors: "active" });
  await expect(page.locator(CANVAS)).toHaveCSS("filter", "none");
  await expect(page.locator(CANVAS)).toHaveCSS("opacity", "0.9");
});
