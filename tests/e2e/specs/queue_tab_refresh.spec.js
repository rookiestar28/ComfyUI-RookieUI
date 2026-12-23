import { expect, test } from "@playwright/test";

// The harness answers /rookieui/queue with window.__rookieuiQueue once a test sets it: a queue that changes after
// the page has loaded.
const setQueue = (page, remaining, jobs) =>
  page.evaluate(
    (queue) => {
      window.__rookieuiQueue = queue;
    },
    { source: "host", queue_remaining: remaining, jobs },
  );

test.beforeEach(async ({ page }) => {
  await page.goto("test-harness.html");
  await expect(page.locator("#rookieui-shell-title")).toBeVisible();
});

test("Queue: opening the tab shows what has changed since the page loaded", async ({ page }) => {
  await setQueue(page, 3, [{ id: "queued-after-load", status: "pending", reusable_outputs: [] }]);

  await page.locator("#rookieui-tab-queue").click();

  await expect(page.locator("#rookieui-queue-list")).toContainText("queued-after-load");
  await expect(page.locator("#rookieui-queue-remaining")).toHaveText("Queue remaining: 3");
});

test("Queue: an open tab shows a job pending, running and cancelled without a click", async ({ page }) => {
  await page.locator("#rookieui-tab-queue").click();
  const chip = page.locator("#rookieui-queue-list .rookieui-shell__chip").first();

  for (const [status, remaining] of [["pending", 1], ["in_progress", 1], ["cancelled", 0]]) {
    await setQueue(page, remaining, [{ id: "watched-job", status, reusable_outputs: [] }]);
    await expect(chip).toHaveAttribute("data-status", status, { timeout: 3000 });
  }
  await expect(page.locator("#rookieui-queue-remaining")).toHaveText("Queue remaining: 0");
});
