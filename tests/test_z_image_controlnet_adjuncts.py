from __future__ import annotations

import itertools
import unittest
from pathlib import Path
from unittest import mock

from rookieui.services.model_inventory import ModelInventorySnapshot, resolve_text_encoder_selector_context
from rookieui.services.txt2img import normalize_txt2img_request
from rookieui.services.workflow_translation import translate_txt2img_request
from rookieui.services.xyz_plot_estimate import build_xyz_plot_estimate_payload

PATCH = "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors"
OWN_MODEL = "sdxl-controlnet-depth.safetensors"
LORA = "synthetic_detail"
HIRES = {
    "hires_enabled": True, "hires_scale": 1.5, "hires_steps": 6, "hires_denoise": 0.4,
    "hires_upscale_method": "bislerp",
}
# Which pass gets the patched model, for each Hires scope of the unit.
SCOPES = {"both": (True, True), "low_res_only": (True, False), "high_res_only": (False, True)}
GENERIC_CONTROLNET = {
    "ControlNetLoader", "DiffControlNetLoader", "RookieUIControlNetApplyNativeAdvanced", "RookieUIControlNetPreprocess",
}
OWN_REFUSED = "ADetailer cannot use its own ControlNet model on Z-Image Turbo."
REPEAT_REFUSED = "ADetailer can repeat only a Canny ControlNet on Z-Image Turbo."


def _inventory() -> ModelInventorySnapshot:
    return ModelInventorySnapshot(
        source="host",
        checkpoints=["SDXL\\realvisxl.safetensors"],
        diffusion_models=["zimage\\z_image_turbo_bf16.safetensors"],
        vae=["ae.safetensors"],
        text_encoders=["qwen_3_4b.safetensors"],
        controlnet=[OWN_MODEL],
        model_patches=[PATCH],
        loras=[f"{LORA}.safetensors"],
        default_checkpoint="SDXL\\realvisxl.safetensors",
        default_vae="ae.safetensors",
        default_text_encoder="qwen_3_4b.safetensors",
    )


def _unit(module: str = "canny", *, mask: bool = False, **extra: object) -> dict[str, object]:
    unit: dict[str, object] = {
        "enabled": True, "module": module, "model": PATCH, "image_asset": "source-image", "weight": 0.75, **extra,
    }
    if mask:
        unit.update(use_mask=True, mask_asset="source-mask")
    return unit


def _detail(mode: str, **controlnet: object) -> dict[str, object]:
    unit = {"enabled": True, "detector": "face_yolov8n.pt", "controlnet": {"mode": mode, **controlnet}}
    return {"adetailer": {"enabled": True, "units": [unit]}}


def _refusal(action) -> str | None:
    try:
        action()
    except ValueError as exc:
        return str(exc)
    return None


def _ids(workflow: dict, class_type: str) -> list[str]:
    return [node_id for node_id, node in workflow.items() if node["class_type"] == class_type]


def _chain(workflow: dict, ref: object) -> list[str]:
    """Class types from a sampler's model input back to the diffusion model loader."""
    names = []
    while isinstance(ref, list):
        node = workflow[ref[0]]
        names.append(node["class_type"])
        ref = node["inputs"].get("model")
    return names


def _patched(workflow: dict, sampler: dict) -> bool:
    return "QwenImageDiffsynthControlnet" in _chain(workflow, sampler["model"])


def _sampler(workflow: dict, latent_class: str) -> dict:
    found = [
        node["inputs"] for node in workflow.values()
        if node["class_type"] == "KSampler"
        and workflow[node["inputs"]["latent_image"][0]]["class_type"] == latent_class
    ]
    if len(found) != 1:
        raise AssertionError(f"{len(found)} samplers on {latent_class}")
    return found[0]


class _Base(unittest.TestCase):
    def setUp(self) -> None:
        patcher = mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__))
        patcher.start()
        self.addCleanup(patcher.stop)

    def normalize(self, **extra: object):
        payload = {"profile": "z_image_turbo", "prompt": "synthetic", "seed": 1, **extra}
        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=_inventory()):
            return normalize_txt2img_request(payload)

    def graph(self, **extra: object) -> dict:
        return translate_txt2img_request(self.normalize(**extra)).to_payload()["workflow"]


class ZImageTurboCombinationTests(_Base):
    def test_hires_scope_chooses_the_model_of_each_pass(self) -> None:
        for scope, lora, mask in itertools.product(SCOPES, (False, True), (False, True)):
            first_patched, second_patched = SCOPES[scope]
            with self.subTest(scope=scope, lora=lora, mask=mask):
                prompt = f"synthetic <lora:{LORA}.safetensors:0.8>" if lora else "synthetic"
                workflow = self.graph(prompt=prompt, controlnet_units=[_unit(mask=mask, hr_option=scope)], **HIRES)
                first = _sampler(workflow, "EmptySD3LatentImage")
                second = _sampler(workflow, "LatentUpscaleBy")

                self.assertEqual(_patched(workflow, first), first_patched)
                self.assertEqual(_patched(workflow, second), second_patched)
                self.assertEqual(
                    len(_ids(workflow, "ModelSamplingAuraFlow")), len({first_patched, second_patched})
                )
                self.assertEqual(len(_ids(workflow, "ModelPatchLoader")), 1)
                self.assertEqual(len(_ids(workflow, "QwenImageDiffsynthControlnet")), 1)
                self.assertEqual((second["seed"], second["steps"], second["denoise"]), (first["seed"], 6, 0.4))
                self.assertEqual((second["positive"], second["negative"]), (first["positive"], first["negative"]))
                upscale = workflow[second["latent_image"][0]]["inputs"]
                self.assertEqual((upscale["upscale_method"], upscale["scale_by"]), ("bislerp", 1.5))
                self.assertEqual(workflow[upscale["samples"][0]]["inputs"], first)
                for sampler in (first, second):
                    self.assertEqual(any("Lora" in name for name in _chain(workflow, sampler["model"])), lora)
                control = workflow[_ids(workflow, "QwenImageDiffsynthControlnet")[0]]["inputs"]
                self.assertEqual("mask" in control, mask)
                self.assertFalse(GENERIC_CONTROLNET & {node["class_type"] for node in workflow.values()})

    def test_the_scope_is_ignored_without_hires(self) -> None:
        workflow = self.graph(controlnet_units=[_unit(hr_option="high_res_only")])

        self.assertTrue(_patched(workflow, _sampler(workflow, "EmptySD3LatentImage")))
        self.assertEqual(len(_ids(workflow, "ModelSamplingAuraFlow")), 1)
        self.assertEqual(_ids(workflow, "LatentUpscaleBy"), [])

    def test_adetailer_without_a_repeat_uses_the_plain_model(self) -> None:
        for hires in (False, True):
            with self.subTest(hires=hires):
                workflow = self.graph(controlnet_units=[_unit()], **_detail("none"), **(HIRES if hires else {}))
                detail = _sampler(workflow, "RookieUIVAEEncodeForInpaint")

                self.assertFalse(_patched(workflow, detail))
                self.assertEqual(len(_ids(workflow, "QwenImageDiffsynthControlnet")), 1)
                self.assertEqual(len(_ids(workflow, "Canny")), 1)
                self.assertNotIn("ControlNet", workflow[detail["positive"][0]]["class_type"])

    def test_adetailer_repeats_a_canny_unit_on_the_picture_it_refines(self) -> None:
        for hires, mask in itertools.product((False, True), (False, True)):
            with self.subTest(hires=hires, mask=mask):
                workflow = self.graph(
                    controlnet_units=[_unit(mask=mask)], **_detail("passthrough"), **(HIRES if hires else {})
                )
                detail = _sampler(workflow, "RookieUIVAEEncodeForInpaint")
                self.assertEqual(
                    _chain(workflow, detail["model"]),
                    ["ModelSamplingAuraFlow", "QwenImageDiffsynthControlnet", "UNETLoader"],
                )
                repeat_id = workflow[detail["model"][0]]["inputs"]["model"][0]
                repeat = workflow[repeat_id]["inputs"]
                primary = next(
                    workflow[node_id]["inputs"]
                    for node_id in _ids(workflow, "QwenImageDiffsynthControlnet") if node_id != repeat_id
                )
                self.assertEqual(len(_ids(workflow, "ModelPatchLoader")), 1)
                for name in ("model_patch", "strength", "mask"):
                    self.assertEqual(repeat.get(name), primary.get(name))
                canny = workflow[repeat["image"][0]]
                self.assertEqual(canny["class_type"], "Canny")
                decode = workflow[canny["inputs"]["image"][0]]
                self.assertEqual(decode["class_type"], "VAEDecode")
                main = _sampler(workflow, "LatentUpscaleBy" if hires else "EmptySD3LatentImage")
                self.assertEqual(workflow[decode["inputs"]["samples"][0]]["inputs"], main)
                primary_canny = workflow[primary["image"][0]]["inputs"]
                for name in ("low_threshold", "high_threshold"):
                    self.assertEqual(canny["inputs"][name], primary_canny[name])

    def test_the_two_adetailer_modes_it_cannot_run_are_refused(self) -> None:
        own = _detail("custom", module="canny", model=OWN_MODEL)
        depth = _unit("depth", preprocessed_control_map=True)

        self.assertEqual(_refusal(lambda: self.normalize(controlnet_units=[_unit()], **own)), OWN_REFUSED)
        self.assertEqual(_refusal(lambda: self.normalize(**own)), OWN_REFUSED)
        self.assertEqual(
            _refusal(lambda: self.normalize(controlnet_units=[depth], **_detail("passthrough"))), REPEAT_REFUSED
        )
        # With no unit there is nothing to repeat, and ADetailer alone stays as it was.
        self.assertIsNone(_refusal(lambda: self.normalize(**_detail("passthrough"))))

    def test_xyz_plot_takes_hires_axes_and_refuses_before_anything_is_stored(self) -> None:
        def estimate(**extra: object):
            return build_xyz_plot_estimate_payload({
                "mode": "txt2img",
                "base_request": {"profile": "z_image_turbo", "prompt": "synthetic", **extra},
                "axes": [{"axis_id": "hires_steps", "values": "4,8"}],
            })

        depth = _unit("depth", preprocessed_control_map=True)
        own = _detail("custom", module="canny", model=OWN_MODEL)
        self.assertIsNone(_refusal(lambda: estimate(controlnet_units=[_unit()])))
        self.assertEqual(_refusal(lambda: estimate(controlnet_units=[_unit()], **own)), OWN_REFUSED)
        self.assertEqual(
            _refusal(lambda: estimate(controlnet_units=[depth], **_detail("passthrough"))), REPEAT_REFUSED
        )


class Qwen34bPairingTests(unittest.TestCase):
    def test_a_file_named_qwen3_4b_is_paired_before_any_other_qwen_file(self) -> None:
        # klein_4b_distilled is deferred (CURRENT_HOST_DEFERRED_PROFILE_IDS): it is not offered and has no hints.
        for profile in ("z_image", "z_image_turbo", "klein_4b"):
            with self.subTest(profile=profile):
                def paired(*names: str, profile: str = profile) -> str:
                    inventory = ModelInventorySnapshot(source="host", text_encoders=list(names))
                    return resolve_text_encoder_selector_context(profile, inventory)

                self.assertEqual(
                    paired("qwen_2.5_vl_7b_fp8_scaled.safetensors", "qwen3_4b.safetensors"), "qwen3_4b.safetensors"
                )
                self.assertEqual(paired("qwen3_4b.safetensors", "qwen_3_4b.safetensors"), "qwen_3_4b.safetensors")


if __name__ == "__main__":
    unittest.main()
