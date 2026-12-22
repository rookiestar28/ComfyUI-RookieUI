import { expect, test } from "@playwright/test";

const HEADER = "header.rookieui-shell__header";
const CONTENT = ".rookieui-shell__content";

async function open(page) {
  await page.goto("test-harness.html");
  await page.locator("#rookieui-shell-title").waitFor({ state: "visible" });
  // The harness gives the sidebar no height; the host does, and only then does the page scroll under the bar.
  await page.locator(".rookieui-shell").evaluate((node) => { node.style.height = "700px"; });
}

const face = (page) => page.locator(HEADER).evaluate((node) => {
  const style = getComputedStyle(node);
  const parts = style.backgroundColor.match(/[\d.]+/g) ?? [];
  return { alpha: parts.length === 4 ? Number(parts[3]) : 1, blur: style.backdropFilter };
});

test("the title bar is the one glass element, and the page passes under it", async ({ page }) => {
  await open(page);
  const blurred = await page.evaluate(() => [...document.querySelectorAll(".rookieui-shell, .rookieui-shell *")]
    .filter((node) => getComputedStyle(node).backdropFilter !== "none")
    .map((node) => node.tagName.toLowerCase()));
  expect(blurred).toEqual(["header"]);
  expect((await face(page)).alpha).toBeCloseTo(0.8, 2);

  const [bar, content, shell] = await Promise.all(
    [HEADER, CONTENT, ".rookieui-shell"].map((selector) => page.locator(selector).first().boundingBox()),
  );
  expect(content.y).toBeCloseTo(shell.y, 0);
  expect(bar.y - shell.y).toBeCloseTo(8, 0);
  expect(bar.height).toBeCloseTo(48, 0);
  // At the top of a page its content starts 16px below the bar, as on the Main board.
  const pane = await page.locator("#rookieui-pane-txt2img").boundingBox();
  expect(pane.y - (bar.y + bar.height)).toBeCloseTo(16, 0);
});

test("a focused control on the bar stands its ring on an opaque ground", async ({ page }) => {
  await open(page);
  const focused = () => page.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return { id: document.activeElement.id, shadow: style.boxShadow, offset: style.outlineOffset };
  });
  // Reached by the keyboard, so that the ring is drawn.
  await page.locator("#rookieui-view-github").focus();
  await page.keyboard.press("Shift+Tab");
  const key = await focused();
  expect(key.id).toMatch(/^rookieui-tab-/);
  expect(key.shadow).toContain("0px 0px 0px 4px");
  expect(key.offset).toBe("1px");
  await page.keyboard.press("Tab");
  const link = await focused();
  expect(link.id).toBe("rookieui-view-github");
  expect(link.shadow).toContain("0px 0px 0px 6px");
});

for (const [name, emulate] of [
  ["less transparency", async (page) => (await page.context().newCDPSession(page))
    .send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] })],
  ["more contrast", async (page) => (await page.context().newCDPSession(page))
    .send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-contrast", value: "more" }] })],
  ["forced colours", (page) => page.emulateMedia({ forcedColors: "active" })],
]) {
  test(`with ${name} the title bar is solid`, async ({ page }) => {
    await open(page);
    await emulate(page);
    await expect.poll(() => face(page)).toEqual({ alpha: 1, blur: "none" });
  });
}

test("without blur support the title bar is solid: the rule for it is shipped", async ({ page }) => {
  await open(page);
  // Chromium cannot pretend to have no backdrop-filter, so the rule itself is read.
  const fills = await page.evaluate(() => [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
    .filter((rule) => rule instanceof CSSSupportsRule && /^not .*backdrop-filter/.test(rule.conditionText))
    .flatMap((rule) => [...rule.cssRules].map((inner) => `${inner.selectorText} ${inner.style.background}`)));
  expect(fills).toContain(".rookieui-shell__header var(--rookieui-glass-solid)");
});

test("tabbing backwards never leaves the focused control under the title bar", async ({ page }) => {
  await open(page);
  await page.locator(CONTENT).evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await page.locator("#rookieui-pane-txt2img button, #rookieui-pane-txt2img input:not([type=hidden])")
    .locator("visible=true").last().focus();
  const barBottom = await page.locator(HEADER).evaluate((node) => node.getBoundingClientRect().bottom);
  let inPage = 0;
  for (let step = 0; step < 80; step += 1) {
    await page.keyboard.press("Shift+Tab");
    const top = await page.evaluate((selector) => {
      const node = document.activeElement;
      return node?.closest(selector) ? node.getBoundingClientRect().top : null;
    }, CONTENT);
    if (top === null) break;
    inPage += 1;
    expect(top, `focused control ${step} is under the bar`).toBeGreaterThanOrEqual(barBottom - 0.5);
  }
  expect(inPage).toBeGreaterThan(20);
  // The walk must have scrolled the page, or nothing was tested.
  expect(await page.locator(CONTENT).evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(200);
});

test("each page starts below the title bar after a page change", async ({ page }) => {
  await open(page);
  for (const tab of ["img2img", "extras", "pnginfo", "queue", "txt2img"]) {
    await page.locator(`#rookieui-tab-${tab}`).click();
    await page.locator(CONTENT).evaluate((node) => node.scrollTo(0, 0));
    const pane = await page.locator(`#rookieui-pane-${tab}`).boundingBox();
    const bar = await page.locator(HEADER).boundingBox();
    expect(pane.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
});
