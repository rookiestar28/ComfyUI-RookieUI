// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";

import { hostJson } from "../../scripts/run_qwen21_live_ui.mjs";

const CONFIG = { base_url: "http://127.0.0.1:8188" };

describe("live UI tool host routes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("every host request goes through /api", async () => {
    const urls = [];
    vi.stubGlobal("fetch", async (url) => {
      urls.push(String(url));
      return { status: 200, json: async () => ({}) };
    });

    for (const path of ["/system_stats", "/queue", "/rookieui/bootstrap", "/rookieui/queue/abc?client_id=x"]) {
      await hostJson(CONFIG, path);
    }

    expect(urls).toEqual([
      "http://127.0.0.1:8188/api/system_stats",
      "http://127.0.0.1:8188/api/queue",
      "http://127.0.0.1:8188/api/rookieui/bootstrap",
      "http://127.0.0.1:8188/api/rookieui/queue/abc?client_id=x",
    ]);
  });

  test("the only other request site is the page itself", () => {
    const path = fileURLToPath(new URL("../../scripts/run_qwen21_live_ui.mjs", import.meta.url));
    const source = readFileSync(path, "utf8");
    expect(source.match(/\bfetch\(/g)).toHaveLength(2);
    expect(source).toContain("fetch(`${config.base_url}/`)");
  });
});
