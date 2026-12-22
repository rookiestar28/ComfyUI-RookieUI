// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../web");
const HOST_ROUTES = [
  "view", "history", "object_info", "prompt", "queue", "upload", "interrupt", "system_stats", "userdata",
];
const ROUTE_LITERAL = new RegExp(
  "([\"'`])(\\/(?:" + HOST_ROUTES.join("|") + ")(?![\\w-])(?:(?!\\1)[^\\n])*)\\1",
  "g",
);
const COMMENT_LINE = /^\s*(\/\/|\*)/;

// Every host route literal that may exist, and why each one is safe.
const ALLOWED = {
  // Requests through the host fetch function, which adds the prefix and the base path.
  "api/rookieui_inventory_api.js": ["/object_info"],
  "api/rookieui_queue_api.js": ["/history/${encodeURIComponent(normalizedPromptId)}"],
  // One request through resolveHostApiUrl, then two path comparisons that send nothing.
  "rookieui_generation_runtime.js": ["/view?${params.toString()}", "/view", "/view"],
  // A request through the resolver the shell injects. This scan pins only the literal: the call around it
  // is checked by the mask editor unit test.
  "sidebar_tabs/rookieui_img2img_mask_editor.js": [
    "/view?filename=${encodeURIComponent(raw)}&subfolder=&type=output",
  ],
};

function listScripts(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "tests" ? [] : listScripts(path);
    }
    return entry.name.endsWith(".js") ? [path] : [];
  });
}

function readWebScripts() {
  return listScripts(WEB_ROOT).map((path) => ({
    name: relative(WEB_ROOT, path).replaceAll("\\", "/"),
    source: readFileSync(path, "utf8"),
  }));
}

function collectRouteLiterals(files) {
  const found = {};
  for (const { name, source } of files) {
    const code = source
      .split("\n")
      .map((line) => (COMMENT_LINE.test(line) ? "" : line))
      .join("\n");
    const literals = Array.from(code.matchAll(ROUTE_LITERAL), (match) => match[2]);
    if (literals.length) {
      found[name] = literals;
    }
  }
  return found;
}

describe("host route literals in shipped JavaScript", () => {
  test("only the allowed request sites and comparisons start with a host route", () => {
    expect(collectRouteLiterals(readWebScripts())).toEqual(ALLOWED);
  });

  test("a planted raw route is reported", () => {
    const planted = { name: "planted.js", source: 'fetch("/view?filename=x");\nfetch(`/prompt`);\n' };
    const found = collectRouteLiterals([...readWebScripts(), planted]);
    expect(found).not.toEqual(ALLOWED);
    expect(found["planted.js"]).toEqual(["/view?filename=x", "/prompt"]);
  });

  test("comments, own routes and longer names are not reported", () => {
    const source = '// "/queue"\n * "/upload"\nconst a = "/rookieui/queue";\nconst b = "/prompts";\n';
    expect(collectRouteLiterals([{ name: "clean.js", source }])).toEqual({});
  });
});
