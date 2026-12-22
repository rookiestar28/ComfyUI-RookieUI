const { test, expect } = require("@playwright/test");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNkZGJmYGZmbgAAANUAkaVBWMMAAAAASUVORK5CYII=",
  "base64",
);

test("the mask editor loads an asset name through the host API prefix", async ({ page }) => {
  const viewPaths = [];
  // The shared mock host has no apiURL; this spec gives the page one, as a real host has.
  await page.addInitScript(() => {
    window.app = { api: { apiURL: (route) => `/api${route}` } };
  });
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.endsWith("/view")) {
      viewPaths.push(pathname);
    }
  });
  await page.route(/\/api\/view\?/, (route) => route.fulfill({ contentType: "image/png", body: PNG }));

  await page.goto("test-harness.html");
  await page.locator("#rookieui-tab-img2img").click();
  await page.locator("#rookieui-img2img-generation-mode-inpaint").click();
  await page.locator("#rookieui-image-asset").fill("host-prefix-source.png");
  await page.locator("#rookieui-img2img-image-dropzone").hover();
  await page.locator("#rookieui-img2img-source-reset").click();

  await expect(page.locator("#rookieui-img2img-mask-editor-status")).toHaveText(
    "Source image ready for mask drawing.",
  );
  // The browser may ask for the same image twice; every request must carry the prefix.
  expect([...new Set(viewPaths)]).toEqual(["/api/view"]);
});
