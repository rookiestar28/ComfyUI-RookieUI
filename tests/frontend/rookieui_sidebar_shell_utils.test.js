import { describe, expect, test } from "vitest";

import {
  applySizeLimits,
  buildProfileLookup,
  fitSizeToProfile,
  syncEffectiveControls,
} from "../../web/rookieui_sidebar_shell_utils.js";

describe("sidebar shell profile lookup", () => {
  test("preserves the bounded Ideogram mode contract while merging family metadata", () => {
    const lookup = buildProfileLookup({
      parity: { profiles: [{ id: "ideogram4", title: "Ideogram v4" }] },
      model_families: {
        entries: [
          {
            id: "ideogram4",
            title: "Ideogram v4",
            translation_base_family: "sdxl",
            public_base_family: "ideogram4",
            ideogram_modes: ["quality", "default", "turbo"],
            default_ideogram_mode: "default",
          },
        ],
      },
    });

    expect(lookup.get("ideogram4")).toMatchObject({
      ideogram_modes: ["quality", "default", "turbo"],
      default_ideogram_mode: "default",
    });
  });

  test("preserves template LoRA activation defaults independently from selector availability", () => {
    const lookup = buildProfileLookup({
      parity: { profiles: [{ id: "krea2_turbo", title: "Krea-2 Turbo" }] },
      model_families: {
        entries: [
          {
            id: "krea2_turbo",
            title: "Krea-2 Turbo",
            template_lora_visible: true,
            default_template_lora_enabled: false,
            default_template_lora_strength: 0.8,
            default_template_lora_trigger_word: "muted minimalist sketch style",
            template_lora_trigger_visible: true,
          },
        ],
      },
    });

    expect(lookup.get("krea2_turbo")).toMatchObject({
      default_template_lora_enabled: false,
      default_template_lora_strength: 0.8,
      default_template_lora_trigger_word: "muted minimalist sketch style",
      template_lora_trigger_visible: true,
    });
  });
});

describe("size limits of a model", () => {
  const roomy = { title: "Roomy", max_dimension: 6272, dimension_step: 32, max_area_megapixels: 20, max_edit_megapixels: 20 };
  const size = (value) => ({ value: String(value) });

  test("gives the size controls the model's limits and copies the values again", () => {
    const copied = [];
    const sizeInputs = ["width", "widthSlider"].map((name) => ({ __syncBinding: () => copied.push(name) }));
    const editMegapixelsInput = {};

    applySizeLimits(roomy, { sizeInputs, editMegapixelsInput });

    expect(sizeInputs.map((input) => [input.max, input.step])).toEqual([["6272", "32"], ["6272", "32"]]);
    expect(editMegapixelsInput.max).toBe("20");
    expect(copied).toEqual(["width", "widthSlider"]);
  });

  test("leaves a size the model takes", () => {
    const [width, height] = [size(2720), size(1536)];

    expect(fitSizeToProfile(roomy, width, height)).toBe("");
    expect([width.value, height.value]).toEqual(["2720", "1536"]);
  });

  test("scales a size the model refuses, both sides by one factor, and says so", () => {
    const [width, height] = [size(4096), size(2304)];

    const note = fitSizeToProfile({ title: "Plain" }, width, height);

    expect([width.value, height.value]).toEqual(["2048", "1152"]);
    expect(note).toBe("Size set to 2048 x 1152: Plain allows up to 2048 a side, in steps of 8.");
  });

  test("keeps within the model's area as well as its sides", () => {
    const [width, height] = [size(6272), size(6272)];

    const note = fitSizeToProfile(roomy, width, height);

    expect([width.value, height.value]).toEqual(["4576", "4576"]);
    expect(Number(width.value) * Number(height.value)).toBeLessThanOrEqual(20 * 1024 * 1024);
    expect(note).toContain("20 MP");
  });
});

describe("effective parameter modes", () => {
  // The payload as the backend builds it: parity profiles carry neither mode, family entries carry both.
  const hostCapabilities = (entry) => ({
    parity: { profiles: [{ id: entry.id, title: entry.title }] },
    model_families: { entries: [entry] },
  });

  test("keeps the parameter modes of a family when the parity profile has none", () => {
    const lookup = buildProfileLookup(
      hostCapabilities({
        id: "flux2_dev",
        title: "Flux.2 Dev",
        aliases: ["flux.2 dev"],
        scheduler_control_mode: "flux2",
        negative_prompt_mode: "unused",
      }),
    );

    expect(lookup.get("flux2_dev")).toMatchObject({ scheduler_control_mode: "flux2", negative_prompt_mode: "unused" });
    expect(lookup.get("flux.2 dev")).toMatchObject({ scheduler_control_mode: "flux2", negative_prompt_mode: "unused" });
  });

  test("carries the size limits of a family, and today's limits for one that states none", () => {
    const stated = buildProfileLookup(
      hostCapabilities({
        id: "roomy",
        title: "Roomy",
        max_dimension: 6272,
        dimension_step: 32,
        max_area_megapixels: 20,
        max_edit_megapixels: 20,
      }),
    );
    const silent = buildProfileLookup(hostCapabilities({ id: "sd15", title: "SD1.5" }));

    expect(stated.get("roomy")).toMatchObject({
      max_dimension: 6272,
      dimension_step: 32,
      max_area_megapixels: 20,
      max_edit_megapixels: 20,
    });
    expect(silent.get("sd15")).toMatchObject({
      max_dimension: 2048,
      dimension_step: 8,
      max_area_megapixels: 0,
      max_edit_megapixels: 8,
    });
  });

  test("reads a family that states no mode as encoded and generic", () => {
    const lookup = buildProfileLookup(hostCapabilities({ id: "sd15", title: "SD1.5" }));

    expect(lookup.get("sd15")).toMatchObject({ scheduler_control_mode: "generic", negative_prompt_mode: "encoded" });
  });

  const control = (value) => ({ value, hidden: false, disabled: false, dataset: {} });
  const controls = () => ({
    schedulerField: control(""),
    schedulerInput: control("karras"),
    negativePromptField: control(""),
    negativePromptInput: control("low quality"),
    negativePromptWorkbench: control(""),
  });

  test("hides an unused negative prompt and keeps its text", () => {
    const nodes = controls();

    syncEffectiveControls({ negative_prompt_mode: "zeroed", scheduler_control_mode: "generic" }, nodes);

    expect(nodes.negativePromptField.hidden).toBe(true);
    expect(nodes.negativePromptInput.disabled).toBe(true);
    expect(nodes.negativePromptWorkbench.hidden).toBe(true);
    expect(nodes.negativePromptInput.value).toBe("low quality");
  });

  test("still clears a schedule type the model does not use", () => {
    const nodes = controls();

    syncEffectiveControls({ negative_prompt_mode: "encoded", scheduler_control_mode: "flux2" }, nodes);

    expect(nodes.schedulerInput.disabled).toBe(true);
    expect(nodes.schedulerInput.value).toBe("");
  });
});
