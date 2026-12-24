import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { createDefaultCapabilities } from "../../web/rookieui_api.js";
import { renderRookieUISidebar } from "../../web/rookieui_sidebar_shell.js";

// Only what the shell needs to be built; the theme is decided before anything in it is read.
function createBootstrapState() {
  return {
    hostSurface: "desktop",
    clientId: "test-client",
    runtimeApi: { addEventListener() {}, removeEventListener() {}, clientId: "test-client" },
    capabilities: createDefaultCapabilities(),
    queue: { queue_remaining: 0, jobs: [] },
    fetchQueueRequest: async () => ({ ok: true, data: { queue_remaining: 0, jobs: [] } }),
  };
}

const root = () => document.documentElement;

function themeWith({ colorScheme = "", className = "", systemDark }) {
  root().style.colorScheme = colorScheme;
  root().className = className;
  vi.stubGlobal("matchMedia", (query) => ({
    matches: query === "(prefers-color-scheme: dark)" && systemDark,
    addEventListener() {},
    removeEventListener() {},
  }));
  const container = document.createElement("div");
  document.body.appendChild(container);
  const dispose = renderRookieUISidebar(container, createBootstrapState());
  const theme = container.dataset.theme;
  dispose?.();
  return theme;
}

describe("the sidebar's theme", () => {
  beforeEach(() => {
    document.body.replaceChildren();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    root().style.colorScheme = "";
    root().className = "";
  });

  test.each([
    ["dark", false, "dark"],
    ["light", true, "normal"],
  ])("follows ComfyUI's colour scheme %s against the system", (colorScheme, systemDark, expected) => {
    expect(themeWith({ colorScheme, systemDark })).toBe(expected);
  });

  test("still follows the class of an older frontend", () => {
    expect(themeWith({ className: "dark-theme", systemDark: false })).toBe("dark");
  });

  test.each(["", "light dark", "normal"])("asks the system when the colour scheme is %j", (colorScheme) => {
    expect(themeWith({ colorScheme, systemDark: true })).toBe("dark");
    expect(themeWith({ colorScheme, systemDark: false })).toBe("normal");
  });
});
