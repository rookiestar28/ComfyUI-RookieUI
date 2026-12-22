// What jsdom cannot prove: focus by keyboard and mouse, dropping, painting and the grey look.
const { test, expect } = require("@playwright/test");

const SECTIONS = [
  "#rookieui-advanced-controls",
  "#rookieui-txt2img-adetailer-section",
  "#rookieui-txt2img-controlnet-section",
];
const SWITCHES = [
  "#rookieui-hires-enabled",
  "#rookieui-txt2img-adetailer-enabled",
  "#rookieui-txt2img-controlnet-enabled-0",
];
const STAGE = "#rookieui-txt2img-controlnet-preview-stage-0";

async function openSidebar(page, profile) {
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toHaveText("RookieUI");
  await page.locator("#rookieui-preset").selectOption(profile);
  for (const selector of SECTIONS) {
    await page.locator(selector).evaluate((node) => {
      node.open = true;
    });
  }
}

async function dropImage(page) {
  await page.locator(STAGE).evaluate((stage) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], "dropped.png", { type: "image/png" }));
    for (const type of ["dragover", "drop"]) {
      stage.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }
  });
}

const storedImage = (page) => page.locator("#rookieui-controlnet-units").evaluate(
  (node) => JSON.parse(node.value || "[]")[0]?.image_data ?? "",
);

test("a supporting model takes a dropped image, so the next test can tell", async ({ page }) => {
  await openSidebar(page, "sd15");
  await dropImage(page);
  await expect.poll(() => storedImage(page)).toContain("data:image/png");
});

test("greyed sections look grey and take no input by mouse, keyboard or drop", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openSidebar(page, "flux");

  for (const selector of SWITCHES) {
    await expect(page.locator(selector)).toBeDisabled();
    await page.locator(selector).click({ force: true });
    await expect(page.locator(selector)).not.toBeChecked();
  }
  for (const selector of SECTIONS) {
    await expect(page.locator(`${selector} > summary`)).toHaveAttribute("title", /^Not available with /);
    await expect(page.locator(`${selector} > summary + *`)).toHaveCSS("opacity", "0.5");
    await expect(page.locator(`${selector} > summary + *`)).toHaveCSS("cursor", "not-allowed");
  }

  // The title still opens and closes the section.
  await page.locator("#rookieui-advanced-controls > summary").click();
  await expect(page.locator("#rookieui-advanced-controls")).not.toHaveAttribute("open", "");

  await dropImage(page);
  await expect(page.locator(STAGE)).toHaveAttribute("tabindex", "-1");
  expect(await storedImage(page)).toBe("");
  await expect(page.locator(`${SECTIONS[2]} canvas`).first()).toHaveCSS("pointer-events", "none");

  // Tab through the form: inside a greyed section only titles may take the focus.
  await page.locator("#rookieui-prompt").focus();
  const trapped = [];
  const titles = new Set();
  for (let press = 0; press < 150; press += 1) {
    await page.keyboard.press("Tab");
    const reached = await page.evaluate(() => {
      const node = document.activeElement;
      if (!node?.closest(".is-unsupported")) return null;
      return node.matches("summary") ? { title: node.parentElement.id } : { control: node.id || node.tagName };
    });
    if (reached?.control) trapped.push(reached.control);
    if (reached?.title) titles.add(reached.title);
  }
  expect(trapped).toEqual([]);
  // Without this the loop would also pass when the focus never got as far as the sections.
  expect([...titles]).toEqual(expect.arrayContaining(SECTIONS.map((selector) => selector.slice(1))));
  expect(errors).toEqual([]);
});

test("another unit switch on Z-Image Turbo looks and behaves greyed", async ({ page }) => {
  await openSidebar(page, "z_image_turbo");
  await page.locator(SWITCHES[2]).check();

  await expect(page.locator("#rookieui-txt2img-controlnet-enabled-1")).toBeDisabled();
  await expect(page.locator("#rookieui-txt2img-controlnet-enabled-field-1")).toHaveCSS("opacity", "0.5");
  // Z-Image Turbo takes Hires and ADetailer beside its one ControlNet unit.
  await expect(page.locator(SWITCHES[0])).toBeEnabled();
  await expect(page.locator(SWITCHES[1])).toBeEnabled();
});
