import { afterEach, describe, expect, test } from "vitest";

import * as formHelpers from "../../web/rookieui_sidebar_shell_utils.js";
import { createADetailerEditor } from "../../web/sidebar_tabs/rookieui_adetailer_units.js";

const PREFIX = "test-adetailer";
const IGNORED = "ADetailer noise multiplier and face restoration are not supported; the setting was ignored.";

function buildEditor() {
  const host = document.body.appendChild(document.createElement("div"));
  const hiddenInput = formHelpers.createInput("hidden", `${PREFIX}-payload`, "");
  host.appendChild(hiddenInput);
  const editor = createADetailerEditor({
    ...formHelpers,
    idPrefix: PREFIX,
    parent: host,
    hiddenInput,
    catalog: {},
    surface: "img2img",
  });
  return { host, hiddenInput, editor };
}

// The pane stores the hidden input and puts it back after the editor is built.
function restore(hiddenInput, unit) {
  hiddenInput.value = JSON.stringify({ enabled: true, units: [{ enabled: true, prompt: "face", ...unit }] });
  hiddenInput.dispatchEvent(new Event("rookieui:state-restored"));
}

const notice = (host) => host.querySelector(`#${PREFIX}-unsupported-notice`);

describe("createADetailerEditor", () => {
  afterEach(() => document.body.replaceChildren());

  test("does not offer the noise multiplier or face restoration", () => {
    const { host } = buildEditor();

    for (const id of ["use-noise-multiplier", "noise-multiplier", "restore-face"]) {
      expect(host.querySelector(`#${PREFIX}-${id}-0`)).toBeNull();
    }
    expect(host.textContent).not.toContain("Restore faces after ADetailer");
    expect(host.textContent).not.toContain("noise multiplier for img2img");
  });

  test.each([
    ["the noise multiplier", { use_noise_multiplier: true, noise_multiplier: 1.2 }],
    ["face restoration", { restore_face: true }],
  ])("loads a stored %s switch, says that it was ignored, and does not send it", (_name, stored) => {
    const { host, hiddenInput, editor } = buildEditor();
    expect(notice(host)?.hidden).toBe(true);

    restore(hiddenInput, stored);

    expect(notice(host)?.hidden).toBe(false);
    expect(notice(host)?.textContent).toBe(IGNORED);
    const unit = editor.getValue().units[0];
    expect(unit.prompt).toBe("face");
    for (const field of ["use_noise_multiplier", "noise_multiplier", "restore_face"]) {
      expect(unit).not.toHaveProperty(field);
    }
  });

  test("says nothing about a stored state with both switches off", () => {
    const { host, hiddenInput } = buildEditor();

    restore(hiddenInput, { use_noise_multiplier: false, restore_face: false });

    expect(notice(host)?.hidden).toBe(true);
  });
});
