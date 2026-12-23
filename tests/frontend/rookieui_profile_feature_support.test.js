import { describe, expect, test } from "vitest";

import { DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES } from "../../web/rookieui_api.js";

// The same hand-written table as tests/test_profile_feature_support.py, so the offline entries cannot
// drift from the backend manifest.
const ALL = ["adetailer", "controlnet", "hires"];
const HIRES_AND_ADETAILER = ["adetailer", "hires"];
const SUPPORT = {
  sd15: ALL,
  sdxl: ALL,
  pony: ALL,
  illustrious: ALL,
  noob: ALL,
  anima: HIRES_AND_ADETAILER,
  z_image: HIRES_AND_ADETAILER,
  hidream_i1_fast: HIRES_AND_ADETAILER,
  hidream_i1_full: HIRES_AND_ADETAILER,
  hidream_i1_dev_fp8: HIRES_AND_ADETAILER,
  z_image_turbo: ALL,
};

describe("offline profile feature support", () => {
  test("matches the backend support table for every shipped profile", () => {
    for (const entry of DEFAULT_MODEL_FAMILY_REGISTRY_ENTRIES) {
      expect([entry.id, [...entry.supported_adjuncts].sort()]).toEqual([entry.id, SUPPORT[entry.id] ?? []]);
      expect([entry.id, entry.controlnet_unit_limit]).toEqual([entry.id, entry.id === "z_image_turbo" ? 1 : 0]);
      // The folder a unit's own ADetailer model is loaded from; the backend says the same for each profile.
      const folder = entry.support_tier === "parity" ? "checkpoints"
        : entry.id === "z_image_turbo" ? "diffusion_models" : "";
      expect([entry.id, entry.adetailer_checkpoint_category]).toEqual([entry.id, folder]);
    }
  });
});
