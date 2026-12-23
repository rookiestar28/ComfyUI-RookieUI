"""An ADetailer unit may use its own model on Z-Image Turbo, which loads it as a diffusion model."""

from __future__ import annotations

import unittest
from pathlib import Path
from unittest import mock

from rookieui.contracts.family_template_manifest import list_family_template_manifest_entries
from rookieui.services.model_inventory import ModelInventorySnapshot
from rookieui.services.txt2img import normalize_txt2img_request
from rookieui.services.workflow_translation import translate_txt2img_request

PAGE_MODEL = "zimage\\z_image_turbo_bf16.safetensors"
UNIT_MODEL = "zimage\\z_image_turbo_other.safetensors"
SECOND_UNIT_MODEL = "zimage\\z_image_turbo_third.safetensors"
PATCH = "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors"
PAGE_LORA = "synthetic_page.safetensors"
UNIT_LORA = "synthetic_unit.safetensors"
HIRES = {"hires_enabled": True, "hires_scale": 1.5, "hires_steps": 6, "hires_denoise": 0.4}
CANNY_UNIT = {"enabled": True, "module": "canny", "model": PATCH, "image_asset": "source-image", "weight": 0.75}
PROMPT = f"synthetic <lora:{PAGE_LORA}:0.8>"


def _inventory() -> ModelInventorySnapshot:
    return ModelInventorySnapshot(
        source="host",
        checkpoints=["SDXL\\realvisxl.safetensors"],
        diffusion_models=[PAGE_MODEL, UNIT_MODEL, SECOND_UNIT_MODEL],
        vae=["ae.safetensors"],
        text_encoders=["qwen_3_4b.safetensors"],
        model_patches=[PATCH],
        loras=[PAGE_LORA, UNIT_LORA],
        default_checkpoint="SDXL\\realvisxl.safetensors",
        default_vae="ae.safetensors",
        default_text_encoder="qwen_3_4b.safetensors",
    )


def _unit(model: str = UNIT_MODEL, *, lora: bool = True, mode: str = "none") -> dict[str, object]:
    return {
        "enabled": True, "detector": "face_yolov8n.pt", "use_checkpoint": True, "checkpoint_name": model,
        "prompt": f"face <lora:{UNIT_LORA}:0.6>" if lora else "face", "controlnet": {"mode": mode},
    }


def _detail(*units: dict[str, object]) -> dict[str, object]:
    return {"adetailer": {"enabled": True, "units": list(units)}}


def _normalize(**extra: object):
    payload = {"profile": "z_image_turbo", "prompt": PROMPT, "seed": 1, **extra}
    # ADetailer normalization reads the inventory itself, so it needs the same one.
    with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=_inventory()), \
            mock.patch("rookieui.services.adetailer.discover_model_inventory", return_value=_inventory()), \
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)):
        return normalize_txt2img_request(payload)


def _graph(**extra: object) -> dict:
    return translate_txt2img_request(_normalize(**extra)).to_payload()["workflow"]


def _chain(workflow: dict, ref: object, key: str) -> list[tuple[str, str]]:
    """Walk one input back from `ref`: each node's class and the file or value it names."""
    steps = []
    while isinstance(ref, list):
        node = workflow[ref[0]]
        inputs = node["inputs"]
        named = inputs.get("unet_name") or inputs.get("lora_name") or inputs.get("clip_name") or ""
        steps.append((node["class_type"], named))
        ref = inputs.get(key)
    return steps


def _detail_samplers(workflow: dict) -> list[dict]:
    return [
        node["inputs"] for node in workflow.values()
        if node["class_type"] == "KSampler"
        and workflow[node["inputs"]["latent_image"][0]]["class_type"] == "RookieUIVAEEncodeForInpaint"
    ]


def _base_model_chain(workflow: dict) -> list[tuple[str, str]]:
    base = next(
        node["inputs"] for node in workflow.values()
        if node["class_type"] == "KSampler"
        and workflow[node["inputs"]["latent_image"][0]]["class_type"].startswith("Empty")
    )
    return _chain(workflow, base["model"], "model")


def _clip_files(workflow: dict, sampler: dict) -> list[str]:
    encoder = workflow[sampler["positive"][0]]
    return [name for _class, name in _chain(workflow, encoder["inputs"]["clip"], "clip")]


def _loaded(workflow: dict, class_type: str) -> list[str]:
    return [node["inputs"].get("unet_name", "") for node in workflow.values() if node["class_type"] == class_type]


class AcceptanceTests(unittest.TestCase):
    def test_turbo_accepts_a_units_own_model_alone_and_beside_controlnet(self) -> None:
        for extra in ({}, {"controlnet_units": [CANNY_UNIT]}, HIRES):
            with self.subTest(extra=sorted(extra)):
                request = _normalize(**_detail(_unit()), **extra)
                self.assertEqual(request.adetailer.units[0].checkpoint_name, UNIT_MODEL)

    def test_a_model_the_host_does_not_list_as_a_diffusion_model_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            _normalize(**_detail(_unit("SDXL\\realvisxl.safetensors")))

    def test_each_profile_names_the_folder_of_a_units_own_model(self) -> None:
        sd = {"sd15", "sdxl", "pony", "illustrious", "noob"}
        for entry in list_family_template_manifest_entries():
            with self.subTest(profile=entry.id):
                expected = "checkpoints" if entry.id in sd else "diffusion_models" if entry.id == "z_image_turbo" else ""
                self.assertEqual(entry.adetailer_checkpoint_category, expected)
                self.assertEqual(entry.to_registry_payload()["adetailer_checkpoint_category"], expected)


class TurboGraphTests(unittest.TestCase):
    def assert_no_checkpoint_loader(self, workflow: dict) -> None:
        self.assertNotIn("CheckpointLoaderSimple", {node["class_type"] for node in workflow.values()})

    def test_without_controlnet_the_unit_samples_shift_over_its_loras_over_its_own_loader(self) -> None:
        for hires in ({}, HIRES):
            with self.subTest(hires=bool(hires)):
                workflow = _graph(**_detail(_unit()), **hires)
                sampler = _detail_samplers(workflow)[0]

                self.assertEqual(
                    _chain(workflow, sampler["model"], "model"),
                    [("ModelSamplingAuraFlow", ""), ("LoraLoader", UNIT_LORA), ("UNETLoader", UNIT_MODEL)],
                )
                self.assertNotIn(PAGE_LORA, _clip_files(workflow, sampler))
                self.assertIn(UNIT_LORA, _clip_files(workflow, sampler))
                self.assertEqual(
                    _base_model_chain(workflow),
                    [("ModelSamplingAuraFlow", ""), ("LoraLoader", PAGE_LORA), ("UNETLoader", PAGE_MODEL)],
                )
                self.assert_no_checkpoint_loader(workflow)

    def test_beside_controlnet_without_a_repeat_the_unit_takes_no_patch(self) -> None:
        workflow = _graph(controlnet_units=[CANNY_UNIT], **_detail(_unit()))
        sampler = _detail_samplers(workflow)[0]

        self.assertEqual(
            _chain(workflow, sampler["model"], "model"),
            [("ModelSamplingAuraFlow", ""), ("LoraLoaderModelOnly", UNIT_LORA), ("UNETLoader", UNIT_MODEL)],
        )
        self.assert_no_checkpoint_loader(workflow)

    def test_a_repeated_canny_patches_the_units_own_model(self) -> None:
        workflow = _graph(controlnet_units=[CANNY_UNIT], **_detail(_unit(mode="passthrough")))
        sampler = _detail_samplers(workflow)[0]

        self.assertEqual(
            _chain(workflow, sampler["model"], "model"),
            [
                ("ModelSamplingAuraFlow", ""),
                ("QwenImageDiffsynthControlnet", ""),
                ("LoraLoaderModelOnly", UNIT_LORA),
                ("UNETLoader", UNIT_MODEL),
            ],
        )
        self.assertEqual(sum(node["class_type"] == "ModelPatchLoader" for node in workflow.values()), 1)
        self.assert_no_checkpoint_loader(workflow)

    def test_two_units_on_different_models_each_have_their_own_chain(self) -> None:
        for extra in ({}, {"controlnet_units": [CANNY_UNIT]}, HIRES):
            with self.subTest(extra=sorted(extra)):
                workflow = _graph(**_detail(_unit(), _unit(SECOND_UNIT_MODEL, lora=False)), **extra)
                first, second = _detail_samplers(workflow)

                self.assertEqual(_chain(workflow, first["model"], "model")[-1], ("UNETLoader", UNIT_MODEL))
                self.assertEqual(
                    _chain(workflow, second["model"], "model"),
                    [("ModelSamplingAuraFlow", ""), ("UNETLoader", SECOND_UNIT_MODEL)],
                )
                self.assertEqual(
                    sorted(_loaded(workflow, "UNETLoader")), sorted([PAGE_MODEL, UNIT_MODEL, SECOND_UNIT_MODEL])
                )
                self.assert_no_checkpoint_loader(workflow)


if __name__ == "__main__":
    unittest.main()
