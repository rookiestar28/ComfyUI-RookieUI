import { expect, test } from "@playwright/test";

// One sweep over the five pages with every section open, in both themes and at three widths: no button's words take
// two lines, the title bar is one row, no text is cut off, a block holds at most one primary key, the two keys of a
// pair are equal in width, and a popup stays at its key when the window changes.

const WIDTHS = [980, 1180, 1600];

const PAGES = [
  { name: "Txt2Img", tab: "txt2img", workbench: true },
  { name: "Img2Img", tab: "img2img", workbench: true },
  { name: "Img2Img with references", tab: "img2img", preset: "qwen_image_21_edit" },
  { name: "Extras", tab: "extras" },
  { name: "PNG Info", tab: "pnginfo" },
  { name: "Queue", tab: "queue" },
];

// The pairs of equal keys. The two keys of a queue row keep their own widths, as drawn.
const PAIRS = [".rookieui-shell__reference-actions", ".rookieui-shell__pnginfo-apply-rail"];

async function openPage(page, { tab, preset, workbench }, theme) {
  await page.emulateMedia({ colorScheme: theme });
  await page.setViewportSize({ width: 1180, height: 1600 });
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
  await page.locator(`#rookieui-tab-${tab}`).click();
  const pane = page.locator(`#rookieui-pane-${tab}`);
  await expect(pane).toBeVisible();
  if (preset) {
    await page.locator("#rookieui-img2img-preset").selectOption(preset);
    await expect(page.locator("#rookieui-img2img-reference-card-10")).toBeVisible();
  }
  // Choice lists are popups, not sections; they are checked on their own below.
  await pane.locator("details:not(.rookieui-shell__xyz-plot-choice-dropdown)").evaluateAll((nodes) => {
    for (const node of nodes) node.open = true;
  });
  if (workbench) {
    if (tab === "txt2img") await page.locator("#rookieui-prompt").fill("red mug, (white table:1.1), soft light");
    for (const toggle of await pane.locator("[id$='-workbench-toggle']").all()) {
      if (await toggle.isVisible()) await toggle.click();
    }
    if (tab === "txt2img") await page.locator("#rookieui-txt2img-workbench-capture").click();
  }
  return pane;
}

// Runs in the page. Each entry names the node, so that one run lists every defect.
function inspect(root, pairs) {
  const found = { wrapped: [], clipped: [], primaries: [], pairs: [], ellipsis: [], unlisted: [] };
  const name = (node) =>
    `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : `.${[...node.classList].join(".")}`}`
    + ` "${(node.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  // Text kept for screen readers only is 1px or clipped away.
  const readOnlyAloud = (node) => {
    for (let at = node; at && at !== root; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.position === "absolute" && (at.offsetWidth <= 1 || at.offsetHeight <= 1)) return true;
      if (style.clipPath === "inset(50%)" || style.clip.startsWith("rect(0")) return true;
    }
    return false;
  };
  const shown = (node) =>
    node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible" && !readOnlyAloud(node);
  const textNodes = (node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const list = [];
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (text.textContent.trim() && shown(text.parentElement)) list.push(text);
    }
    return list;
  };

  for (const button of root.querySelectorAll("button")) {
    if (!shown(button)) continue;
    const lines = [];
    for (const text of textNodes(button)) {
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const rect of range.getClientRects()) {
        if (!rect.width) continue;
        const line = lines.find(
          (at) => Math.min(at.bottom, rect.bottom) - Math.max(at.top, rect.top) > Math.min(at.height, rect.height) / 2,
        );
        if (!line) lines.push({ top: rect.top, bottom: rect.bottom, height: rect.height });
      }
    }
    if (lines.length > 1) found.wrapped.push(`${name(button)} on ${lines.length} lines`);
  }

  const boxes = new Set();
  for (const text of textNodes(root)) {
    let box = text.parentElement;
    if (box.closest("option, svg, textarea")) continue;
    while (box !== root && getComputedStyle(box).display === "inline") box = box.parentElement;
    boxes.add(box);
  }
  for (const box of boxes) {
    const style = getComputedStyle(box);
    const scrolls = (value) => value === "auto" || value === "scroll";
    const wide = box.scrollWidth - box.clientWidth > 1 && !scrolls(style.overflowX);
    const high = box.scrollHeight - box.clientHeight > 1 && !scrolls(style.overflowY);
    if (!wide && !high) continue;
    const onPurpose = style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none";
    found[onPurpose ? "ellipsis" : "clipped"].push(
      `${name(box)} ${box.scrollWidth}x${box.scrollHeight} in ${box.clientWidth}x${box.clientHeight}`,
    );
  }

  // A block is the nearest action rail, fold or card (a card, not a part of one such as its title row). The pane is
  // never a block: it holds them all, so a key that has none of the three is a finding of its own.
  const BLOCK = ".rookieui-shell__action-rail, details, .rookieui-shell__card, [class*='-card']:not([class*='-card-'])";
  const perBlock = new Map();
  for (const key of root.querySelectorAll(".rookieui-shell__button--accent, .rookieui-shell__button--hero")) {
    if (!shown(key)) continue;
    const block = key.parentElement.closest(BLOCK);
    if (!block || block === root || !root.contains(block)) {
      found.primaries.push(`${name(key)} stands in no action rail, fold or card`);
    } else {
      perBlock.set(block, [...(perBlock.get(block) ?? []), key]);
    }
  }
  for (const [block, keys] of perBlock) {
    if (keys.length > 1) found.primaries.push(`${name(block)}: ${keys.map(name).join(" | ")}`);
  }

  const widths = (keys) => keys.map((key) => Math.round(key.getBoundingClientRect().width));
  for (const selector of pairs) {
    for (const row of root.querySelectorAll(selector)) {
      const keys = [...row.querySelectorAll("button")].filter(shown);
      if (!keys.length) continue;
      const [first, second] = widths(keys);
      if (keys.length !== 2 || Math.abs(first - second) > 1) found.pairs.push(`${name(row)}: ${widths(keys)}`);
    }
  }
  // Other rows of two keys are not promised to be equal; they are listed for the reader of the report.
  for (const row of root.querySelectorAll("div")) {
    if (pairs.some((selector) => row.matches(selector)) || row.closest("#rookieui-queue-list")) continue;
    const keys = [...row.children].filter(shown);
    if (keys.length !== 2 || keys.some((key) => key.tagName !== "BUTTON")) continue;
    const [first, second] = widths(keys);
    if (Math.abs(first - second) > 1) found.unlisted.push(`${name(row)}: ${first},${second}`);
  }
  return found;
}

for (const theme of ["light", "dark"]) {
  for (const entry of PAGES) {
    test(`sweep: ${entry.name} holds its text and keys at every width (${theme})`, async ({ page }) => {
      const pane = await openPage(page, entry, theme);
      const failures = [];
      const notes = [];
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 1600 });
        const header = await page.locator("header.rookieui-shell__header").boundingBox();
        if (Math.abs(header.height - 48) > 1) failures.push(`${width}: the title bar is ${header.height}px high`);
        const found = await pane.evaluate(inspect, PAIRS);
        for (const kind of ["wrapped", "clipped", "primaries", "pairs"]) {
          failures.push(...found[kind].map((line) => `${width} ${kind}: ${line}`));
        }
        notes.push(...["ellipsis", "unlisted"].flatMap((kind) => found[kind].map((line) => `${width} ${kind}: ${line}`)));
      }
      if (notes.length) console.log(`sweep notes, ${entry.name} (${theme}):\n  ${notes.join("\n  ")}`);
      expect(failures).toEqual([]);
    });
  }
}

test("sweep: each check finds what it is for", async ({ page }) => {
  const pane = await openPage(page, PAGES[0], "light");
  await pane.evaluate((node) => {
    node.insertAdjacentHTML(
      "afterbegin",
      `<div id="sweep-clipped" style="width:40px;white-space:nowrap;overflow:hidden">far too long for forty pixels</div>
       <button id="sweep-wrapped" style="width:44px;white-space:normal">two words here</button>
       <div class="rookieui-shell__reference-actions" id="sweep-pair" style="display:flex">
         <button style="width:80px">one</button><button style="width:120px">two</button></div>
       <div class="rookieui-shell__card" id="sweep-card">
         <button class="rookieui-shell__button--accent">a</button><button class="rookieui-shell__button--accent">b</button>
       </div>
       <details open id="sweep-fold"><summary>fold</summary>
         <button class="rookieui-shell__button--accent">c</button><button class="rookieui-shell__button--hero">d</button>
       </details>
       <button id="sweep-loose" class="rookieui-shell__button--accent">e</button>`,
    );
  });
  const found = await pane.evaluate(inspect, PAIRS);
  expect(found.clipped.join("\n")).toContain("#sweep-clipped");
  expect(found.wrapped.join("\n")).toContain("#sweep-wrapped");
  expect(found.pairs.join("\n")).toContain("#sweep-pair");
  expect(found.primaries.join("\n")).toContain("#sweep-card");
  expect(found.primaries.join("\n")).toContain("#sweep-fold");
  expect(found.primaries.join("\n")).toContain("#sweep-loose \"e\" stands in no");
});

// The popup lies inside the window, shares columns with its key and stands no more than 8px from it.
const atItsKey = (popup, key) =>
  expect
    .poll(async () => {
      const [box, anchor] = [await popup.boundingBox(), await key.boundingBox()];
      const view = popup.page().viewportSize();
      const problems = [];
      if (box.x < -1 || box.y < -1 || box.x + box.width > view.width + 1 || box.y + box.height > view.height + 1) {
        problems.push(`outside the window: ${JSON.stringify(box)} in ${JSON.stringify(view)}`);
      }
      if (Math.min(box.x + box.width, anchor.x + anchor.width) <= Math.max(box.x, anchor.x)) problems.push("beside its key");
      const gap = Math.max(box.y - (anchor.y + anchor.height), anchor.y - (box.y + box.height), 0);
      if (gap > 8) problems.push(`${Math.round(gap)}px from its key`);
      return problems;
    })
    .toEqual([]);

const scrollToMiddle = (locator) => locator.evaluate((node) => node.scrollIntoView({ block: "center" }));

test("sweep: an open language selector follows its key when the window changes", async ({ page }) => {
  await openPage(page, PAGES[0], "light");
  await page.setViewportSize({ width: 1600, height: 900 });
  const section = page.locator("#rookieui-txt2img-workbench-section");
  const key = section.locator("[data-pw-ui='inline-language']");
  await scrollToMiddle(key);
  await key.click();
  const popup = section.locator("[data-pw-ui='language-selector-popover']");
  await atItsKey(popup, key);
  await page.setViewportSize({ width: 980, height: 800 });
  await scrollToMiddle(key);
  await atItsKey(popup, key);
});

test("sweep: an open XYZ choice list follows its key when the window changes", async ({ page }) => {
  await openPage(page, PAGES[0], "light");
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.locator("#rookieui-txt2img-xyz-plot-axis-z-select").selectOption("checkpoint_name");
  const key = page.locator("#rookieui-txt2img-xyz-plot-axis-z-values-summary");
  await scrollToMiddle(key);
  await key.click();
  const popup = page.locator("#rookieui-txt2img-xyz-plot-axis-z-values-multiselect .rookieui-shell__xyz-plot-choice-panel");
  await atItsKey(popup, key);
  await page.setViewportSize({ width: 980, height: 800 });
  await scrollToMiddle(key);
  await atItsKey(popup, key);
});
