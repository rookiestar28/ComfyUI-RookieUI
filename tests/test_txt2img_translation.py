from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import sys
import unittest
from collections.abc import Iterator
from pathlib import Path
from unittest import mock

from rookieui.api import routes
from rookieui.contracts.family_template_manifest import list_family_template_manifest_entries
from rookieui.contracts.model_family_registry import get_model_family_registry_entry
from rookieui.contracts.models import ModelInventorySnapshot
from rookieui.services.txt2img import normalize_txt2img_request
from rookieui.services.workflow_translation import translate_txt2img_request
from tests.helpers.workflow_chains import clip_chains, model_chains
from tests.test_profile_feature_support import SUPPORT, _inventory as _profile_inventory

_ENHANCED_PROFILES = ("krea2_turbo", "ernie_image", "ernie_image_turbo")


def _text_generate_schema(*, v2: bool) -> dict[str, object]:
    """Static mirror of the legacy INPUT_TYPES view of Core 0.49 TextGenerate or TextGenerateV2."""
    media: dict[str, object] = (
        {name: ("COMFY_AUTOGROW_V3", {}) for name in ("images", "videos", "audios")}
        if v2
        else {"image": ("IMAGE", {}), "video": ("IMAGE", {}), "audio": ("AUDIO", {})}
    )
    return {
        "required": {
            "clip": ("CLIP", {}),
            "prompt": ("STRING", {"multiline": True, "dynamicPrompts": True, "default": ""}),
            "max_length": ("INT", {"default": 512, "min": 1, "max": 32768}),
            "sampling_mode": ("COMFY_DYNAMICCOMBO_V3", {}),
        },
        "optional": {
            **media,
            "thinking": ("BOOLEAN", {"default": False}),
            "use_default_template": ("BOOLEAN", {"default": True}),
            "mtp": ("COMBO", {"default": "auto"}),
            "system_prompt": ("STRING", {"forceInput": True}),
            "model_state": ("MODEL_STATE", {}),
        },
    }


def _host_node_class(schema: dict[str, object]) -> type:
    class HostNode:
        @classmethod
        def INPUT_TYPES(cls) -> dict[str, object]:
            return schema

    return HostNode


def _incompatible_text_generate_v2_classes() -> dict[str, type]:
    missing_input = _text_generate_schema(v2=True)
    del missing_input["optional"]["thinking"]
    wrong_type = _text_generate_schema(v2=True)
    wrong_type["required"]["max_length"] = ("STRING", {})

    class RaisingSchema:
        @classmethod
        def INPUT_TYPES(cls) -> dict[str, object]:
            raise RuntimeError("host schema failure")

    return {
        "missing input": _host_node_class(missing_input),
        "wrong type": _host_node_class(wrong_type),
        "raising schema": RaisingSchema,
    }


@contextlib.contextmanager
def _host_nodes(mappings: dict[str, object] | None) -> Iterator[None]:
    """Run with a fake loaded host `nodes` module, or with none when mappings is None."""
    with mock.patch.dict(sys.modules):
        if mappings is None:
            sys.modules.pop("nodes", None)
        else:
            sys.modules["nodes"] = mock.Mock(NODE_CLASS_MAPPINGS=mappings)
        yield


_BASE_CKPT = "SD15\\base.safetensors"
_DETAIL_CKPT = "SD15\\detailer.safetensors"
_PAGE_LORA = "page_a.safetensors"
_UNIT_LORA = "Unit\\unit_b.safetensors"
_UNKNOWN_LORA = "inline_lora_name must match a host inventory entry."
_OPTION_CODE = "ADETAILER_OPTION_NOT_SUPPORTED"


def _unit_lora_inventory(**extra: object) -> ModelInventorySnapshot:
    values: dict[str, object] = {
        "source": "host",
        "checkpoints": [_BASE_CKPT, _DETAIL_CKPT],
        "loras": [_PAGE_LORA, _UNIT_LORA, "Unit\\twin.safetensors", "Other\\twin.safetensors"],
        "ultralytics_bbox": ["face_yolov8n.pt", "hand_yolov8n.pt"],
        "default_checkpoint": _BASE_CKPT,
        "default_vae": "Automatic",
        "default_text_encoder": "Automatic",
        **extra,
    }
    return ModelInventorySnapshot(**values)


@contextlib.contextmanager
def _unit_lora_host(inventory: ModelInventorySnapshot) -> Iterator[None]:
    """One host list for the request, the ADetailer normalizer and the ADetailer builder.

    A ControlNet unit's picture need not exist.
    """
    with contextlib.ExitStack() as patches:
        patches.enter_context(mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)))
        for module in ("txt2img", "adetailer", "workflow_builders.adetailer"):
            patches.enter_context(
                mock.patch(f"rookieui.services.{module}.discover_model_inventory", return_value=inventory)
            )
        yield


class _FakeJsonRequest:
    def __init__(self, payload: dict[str, object]) -> None:
        self._payload = payload

    async def json(self) -> dict[str, object]:
        return self._payload


class ProfileSizeLimitTests(unittest.TestCase):
    def _normalize_with_roomy_limits(self, **payload: object) -> object:
        roomy = dataclasses.replace(
            get_model_family_registry_entry("sd15"),
            max_dimension=6272,
            dimension_step=32,
            max_area_megapixels=20.0,
        )
        with mock.patch("rookieui.services.txt2img.get_model_family_registry_entry", return_value=roomy):
            return normalize_txt2img_request({"prompt": "wide scene", "profile": "sd15", **payload})

    def test_txt2img_accepts_a_size_within_the_profile_limits(self) -> None:
        request = self._normalize_with_roomy_limits(width=2720, height=1536)

        self.assertEqual((request.width, request.height), (2720, 1536))

    def test_a_size_above_the_profile_limit_is_refused_with_both_numbers(self) -> None:
        for payload, message in (
            ({"width": 6304, "height": 1536}, r"width must be between 64 and 6272 for .*, not 6304"),
            ({"width": 2736, "height": 1536}, r"width must be divisible by 32"),
            ({"width": 6272, "height": 3584}, r"21\.44 MP; .* allows at most 20 MP"),
        ):
            with self.subTest(payload=payload):
                with self.assertRaisesRegex(ValueError, message):
                    self._normalize_with_roomy_limits(**payload)

    def test_profiles_that_state_no_limits_keep_64_to_2048_in_steps_of_8(self) -> None:
        stated = {"minimax_h3_image": (6272, 32, 20.0, 8.0)}
        for entry in list_family_template_manifest_entries():
            with self.subTest(profile=entry.id):
                self.assertEqual(
                    (entry.max_dimension, entry.dimension_step, entry.max_area_megapixels, entry.max_edit_megapixels),
                    stated.get(entry.id, (2048, 8, 0.0, 8.0)),
                )

    def test_a_profile_above_2048_offers_no_hires_or_adetailer(self) -> None:
        # Hires would multiply such a size by up to 2.5, and ADetailer has not been sized for it.
        for entry in list_family_template_manifest_entries():
            if entry.max_dimension > 2048:
                with self.subTest(profile=entry.id):
                    self.assertFalse({"hires", "adetailer"} & set(entry.supported_adjuncts))


class Txt2ImgTranslationTests(unittest.TestCase):
    def _z_image_turbo_inventory(self) -> ModelInventorySnapshot:
        return ModelInventorySnapshot(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=["zimage\\z_image_turbo_bf16.safetensors"],
            vae=["ae.safetensors"],
            text_encoders=["qwen_3_4b.safetensors"],
            controlnet=["sdxl-controlnet-depth.safetensors"],
            model_patches=["Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors"],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="ae.safetensors",
            default_text_encoder="qwen_3_4b.safetensors",
        )

    def _ideogram4_inventory(self, *, include_unconditional: bool = True) -> ModelInventorySnapshot:
        diffusion_models = ["ideogram\\ideogram4_fp8_scaled.safetensors"]
        if include_unconditional:
            diffusion_models.insert(0, "ideogram\\ideogram4_unconditional_fp8_scaled.safetensors")
        return ModelInventorySnapshot(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=diffusion_models,
            vae=["flux2-vae.safetensors", "qwen_image_vae.safetensors"],
            text_encoders=["qwen3vl_8b_fp8_scaled.safetensors", "qwen_3_4b.safetensors"],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="qwen_image_vae.safetensors",
            default_text_encoder="qwen_3_4b.safetensors",
            controlnet=[],
        )

    def _krea2_turbo_inventory(self, *, include_lora: bool = False) -> ModelInventorySnapshot:
        return ModelInventorySnapshot(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=[
                "flux\\flux1-krea-dev_fp8_scaled.safetensors",
                "krea\\krea2_turbo_fp8_scaled.safetensors",
            ],
            vae=["flux2-vae.safetensors", "qwen_image_vae.safetensors"],
            text_encoders=[
                "qwen3vl_8b_fp8_scaled.safetensors",
                "qwen3vl_4b_fp8_scaled.safetensors",
                "qwen_3_4b.safetensors",
            ],
            loras=["Krea\\krea2_darkbrush.safetensors"] if include_lora else [],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="flux2-vae.safetensors",
            default_text_encoder="qwen_3_4b.safetensors",
            controlnet=[],
        )

    def _flux2_dev_inventory(self, *, include_lora: bool = True) -> ModelInventorySnapshot:
        return ModelInventorySnapshot(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=["flux\\flux2_dev_fp8mixed.safetensors"],
            vae=["full_encoder_small_decoder.safetensors"],
            text_encoders=["mistral_3_small_flux2_bf16.safetensors"],
            loras=["Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"] if include_lora else [],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="full_encoder_small_decoder.safetensors",
            default_text_encoder="mistral_3_small_flux2_bf16.safetensors",
            controlnet=[],
        )

    def test_normalize_txt2img_request_applies_sd15_defaults(self) -> None:
        request = normalize_txt2img_request({"prompt": "city skyline"})

        self.assertEqual(request.profile, "sd15")
        self.assertEqual(request.width, 512)
        self.assertEqual(request.height, 512)
        self.assertEqual(request.sampler_name, "euler_ancestral")
        self.assertEqual(request.seed, -1)
        self.assertGreaterEqual(request.execution_seed, 0)
        self.assertEqual(request.primary_model_category, "checkpoints")
        self.assertIn("width", request.applied_defaults)
        self.assertIn("scheduler_name", request.applied_defaults)
        self.assertEqual(request.dtype_profile, "automatic")
        self.assertEqual(request.lora_name, "")

    def test_normalize_txt2img_request_uses_live_sampler_registry_without_silent_substitution(self) -> None:
        host_module = mock.Mock()
        host_module.KSampler.SAMPLERS = ("euler_ancestral", "cfgpp_ud10_ab")
        with mock.patch(
            "rookieui.services.compatibility._load_comfy_samplers_module",
            return_value=host_module,
        ):
            request = normalize_txt2img_request(
                {"prompt": "city skyline", "sampler_name": "cfgpp ud10 ab"}
            )
            with self.assertRaisesRegex(ValueError, "Unsupported RookieUI sampler"):
                normalize_txt2img_request(
                    {"prompt": "city skyline", "sampler_name": "not a sampler"}
                )

        self.assertEqual(request.sampler_name, "cfgpp_ud10_ab")

    def test_normalize_txt2img_request_accepts_supported_dtype_profile(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "dtype_profile": "Automatic (fp16 LoRA)",
            }
        )

        self.assertEqual(request.dtype_profile, "automatic_fp16_lora")

    def test_normalize_txt2img_request_accepts_frontend_edit_megapixels_field(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "profile": "sd15",
                "edit_megapixels": None,
            }
        )

        self.assertIsNone(request.edit_megapixels)

    def test_translate_txt2img_request_embeds_raw_a1111_generation_parameters(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "forest shrine",
                "negative_prompt": "low detail",
                "profile": "sd15",
                "width": 640,
                "height": 768,
                "steps": 22,
                "cfg_scale": 6.5,
                "sampler_name": "Euler a",
                "scheduler_name": "Karras",
                "seed": 1234,
                "clip_skip": 2,
            }
        )

        result = translate_txt2img_request(request).to_payload()
        save_nodes = [
            node
            for node in result["workflow"].values()
            if node["class_type"] == "RookieUISaveImageWithMetadata"
        ]

        self.assertEqual(len(save_nodes), 1)
        parameters = save_nodes[0]["inputs"]["parameters"]
        self.assertIn("forest shrine", parameters)
        self.assertIn("Negative prompt: low detail", parameters)
        self.assertIn("Steps: 22", parameters)
        self.assertIn("Sampler: Euler a", parameters)
        self.assertIn("Schedule type: Karras", parameters)
        self.assertIn("CFG scale: 6.5", parameters)
        self.assertIn("Seed: 1234", parameters)
        self.assertIn("Size: 640x768", parameters)
        self.assertIn("Clip skip: 2", parameters)
        self.assertNotIn("rookieui_origin", parameters)
        self.assertNotIn("client_id", parameters)
        self.assertEqual(
            result["generation_metadata"]["extra_pnginfo"]["rookieui"]["schema"],
            "rookieui.generation_metadata.v1",
        )
        self.assertNotIn("parameters", result["generation_metadata"]["extra_pnginfo"])

    def test_normalize_txt2img_request_normalizes_adetailer_block(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "adetailer": {
                    "enabled": True,
                    "skip_img2img": True,
                    "units": [
                        {
                            "enabled": True,
                            "detector": "face_yolov8n.pt",
                            "prompt": "repair eyes",
                            "controlnet": {"mode": "passthrough"},
                        }
                    ],
                },
            }
        )

        self.assertTrue(request.adetailer.enabled)
        self.assertFalse(request.adetailer.skip_img2img)
        self.assertIn("ADETAILER_SKIP_IMG2IMG_IGNORED", request.adetailer.warning_codes)
        self.assertIn("ADETAILER_DETECTOR_RUNTIME_FALLBACK_MASK", request.adetailer.warning_codes)
        self.assertIn("ADETAILER_CONTROLNET_PASSTHROUGH_EMPTY", request.adetailer.warning_codes)
        self.assertEqual(
            request.adetailer.diagnostics["detector_runtime"],
            "rookieui_native_detector_runtime_with_fallback",
        )
        self.assertEqual(request.adetailer.units[0].detector, "face_yolov8n.pt")
        self.assertEqual(request.adetailer.units[0].controlnet.mode, "passthrough")

    def test_normalize_txt2img_request_accepts_z_image_turbo_controlnet_model_patch(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            request = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "none",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                        }
                    ],
                }
            )

        self.assertEqual(request.profile, "z_image_turbo")
        self.assertEqual(request.controlnet_units[0].model, "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors")

    def test_translate_txt2img_request_builds_z_image_turbo_model_patch_controlnet_graph(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "none",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                            "weight": 0.75,
                        }
                    ],
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        class_types = {node["class_type"] for node in workflow.values()}

        self.assertEqual(result["workflow_kind"], "txt2img-z_image_turbo")
        self.assertIn("ModelPatchLoader", class_types)
        self.assertIn("QwenImageDiffsynthControlnet", class_types)
        self.assertIn("ModelSamplingAuraFlow", class_types)
        self.assertIn("EmptySD3LatentImage", class_types)
        self.assertIn("CLIPTextEncode", class_types)
        self.assertIn("ConditioningZeroOut", class_types)
        self.assertIn("KSampler", class_types)
        self.assertNotIn("ControlNetLoader", class_types)
        self.assertNotIn("DiffControlNetLoader", class_types)
        self.assertNotIn("RookieUIControlNetApplyNativeAdvanced", class_types)
        self.assertNotIn("RookieUIControlNetPreprocess", class_types)

        patch_loader_id, patch_loader = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "ModelPatchLoader"
        )
        qwen_control_id, qwen_control = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "QwenImageDiffsynthControlnet"
        )
        sampling_node_id, sampling_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "ModelSamplingAuraFlow"
        )
        get_size_id, get_size_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "GetImageSize"
        )
        latent_node = next(node for node in workflow.values() if node["class_type"] == "EmptySD3LatentImage")
        sampler_node = next(node for node in workflow.values() if node["class_type"] == "KSampler")

        self.assertEqual(patch_loader["inputs"]["name"], "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors")
        self.assertEqual(qwen_control["inputs"]["model_patch"], [patch_loader_id, 0])
        self.assertEqual(qwen_control["inputs"]["strength"], 0.75)
        self.assertEqual(qwen_control["inputs"]["image"], get_size_node["inputs"]["image"])
        self.assertEqual(latent_node["inputs"]["width"], [get_size_id, 0])
        self.assertEqual(latent_node["inputs"]["height"], [get_size_id, 1])
        self.assertEqual(sampling_node["inputs"]["model"], [qwen_control_id, 0])
        self.assertEqual(sampler_node["inputs"]["model"], [sampling_node_id, 0])

    def test_translate_z_image_turbo_preserves_explicit_zero_controlnet_strength(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "none",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                            "weight": 0.0,
                        }
                    ],
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        control_node = next(
            node for node in result["workflow"].values() if node["class_type"] == "QwenImageDiffsynthControlnet"
        )

        self.assertEqual(normalized.controlnet_units[0].weight, 0.0)
        self.assertEqual(control_node["inputs"]["strength"], 0.0)
        self.assertEqual(result["normalized_request"]["controlnet_units"][0]["weight"], 0.0)

    def test_translate_z_image_turbo_preserves_controlnet_strength_boundary_matrix_and_default(self) -> None:
        scenarios = (
            ("zero", 0.0, 0.0),
            ("minimum_positive", 0.001, 0.001),
            ("missing_default", None, 1.0),
            ("maximum", 2.0, 2.0),
        )

        for label, supplied, expected in scenarios:
            with self.subTest(label=label):
                control_unit = {
                    "enabled": True,
                    "module": "none",
                    "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                    "image_asset": "source-image",
                }
                if supplied is not None:
                    control_unit["weight"] = supplied
                with (
                    mock.patch(
                        "rookieui.services.txt2img.discover_model_inventory",
                        return_value=self._z_image_turbo_inventory(),
                    ),
                    mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
                ):
                    normalized = normalize_txt2img_request(
                        {
                            "prompt": "city skyline",
                            "profile": "z_image_turbo",
                            "controlnet_units": [control_unit],
                        }
                    )

                result = translate_txt2img_request(normalized).to_payload()
                control_node = next(
                    node
                    for node in result["workflow"].values()
                    if node["class_type"] == "QwenImageDiffsynthControlnet"
                )

                self.assertEqual(normalized.controlnet_units[0].weight, expected)
                self.assertEqual(control_node["inputs"]["strength"], expected)
                self.assertEqual(result["normalized_request"]["controlnet_units"][0]["weight"], expected)

    def test_translate_txt2img_request_builds_z_image_turbo_canny_adapter_shape(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "canny",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                            "threshold_a": 30,
                            "threshold_b": 40,
                        }
                    ],
                }
            )
        workflow = translate_txt2img_request(normalized).to_payload()["workflow"]
        scale_id, scale_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "ImageScaleToTotalPixels"
        )
        canny_id, canny_node = next((node_id, node) for node_id, node in workflow.items() if node["class_type"] == "Canny")
        get_size_id, get_size_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "GetImageSize"
        )
        qwen_control = next(node for node in workflow.values() if node["class_type"] == "QwenImageDiffsynthControlnet")
        latent_node = next(node for node in workflow.values() if node["class_type"] == "EmptySD3LatentImage")

        self.assertEqual(scale_node["inputs"]["upscale_method"], "nearest-exact")
        self.assertEqual(scale_node["inputs"]["megapixels"], 1.0)
        self.assertEqual(scale_node["inputs"]["resolution_steps"], 1)
        self.assertEqual(canny_node["inputs"]["image"], [scale_id, 0])
        self.assertEqual(canny_node["inputs"]["low_threshold"], 0.3)
        self.assertEqual(canny_node["inputs"]["high_threshold"], 0.4)
        self.assertEqual(qwen_control["inputs"]["image"], [canny_id, 0])
        self.assertEqual(get_size_node["inputs"]["image"], [canny_id, 0])
        self.assertEqual(latent_node["inputs"]["width"], [get_size_id, 0])
        self.assertEqual(latent_node["inputs"]["height"], [get_size_id, 1])

    def test_translate_txt2img_request_builds_z_image_turbo_depth_adapter_shape(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "depth",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                            "preprocessed_control_map": True,
                        }
                    ],
                }
            )
        workflow = translate_txt2img_request(normalized).to_payload()["workflow"]
        class_types = {node["class_type"] for node in workflow.values()}
        image_id, image_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "RookieUILoadAssetImage"
        )
        qwen_control = next(node for node in workflow.values() if node["class_type"] == "QwenImageDiffsynthControlnet")
        get_size_node = next(node for node in workflow.values() if node["class_type"] == "GetImageSize")

        self.assertEqual(image_node["inputs"]["asset_handle"], "source-image")
        self.assertEqual(qwen_control["inputs"]["image"], [image_id, 0])
        self.assertEqual(get_size_node["inputs"]["image"], [image_id, 0])
        self.assertNotIn("ImageScaleToTotalPixels", class_types)
        self.assertNotIn("RookieUIControlNetPreprocess", class_types)
        self.assertNotIn("LotusConditioning", class_types)

    def test_translate_txt2img_request_builds_z_image_turbo_pose_passthrough_shape(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "openpose",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                            "preprocessed_control_map": True,
                        }
                    ],
                }
            )
        workflow = translate_txt2img_request(normalized).to_payload()["workflow"]
        class_types = {node["class_type"] for node in workflow.values()}
        image_id, image_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "RookieUILoadAssetImage"
        )
        qwen_control = next(node for node in workflow.values() if node["class_type"] == "QwenImageDiffsynthControlnet")
        get_size_node = next(node for node in workflow.values() if node["class_type"] == "GetImageSize")

        self.assertEqual(image_node["inputs"]["asset_handle"], "source-image")
        self.assertEqual(qwen_control["inputs"]["image"], [image_id, 0])
        self.assertEqual(get_size_node["inputs"]["image"], [image_id, 0])
        self.assertNotIn("RookieUIControlNetPreprocess", class_types)
        self.assertNotIn("ImageScaleToTotalPixels", class_types)
        self.assertNotIn("Canny", class_types)

    def test_translate_z_image_turbo_rejects_raw_depth_and_pose_inputs(self) -> None:
        for module in ("depth", "openpose"):
            with (
                self.subTest(module=module),
                mock.patch(
                    "rookieui.services.txt2img.discover_model_inventory",
                    return_value=self._z_image_turbo_inventory(),
                ),
                mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
            ):
                normalized = normalize_txt2img_request(
                    {
                        "prompt": "city skyline",
                        "profile": "z_image_turbo",
                        "controlnet_units": [
                            {
                                "enabled": True,
                                "module": module,
                                "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                                "image_asset": "raw-source-image",
                            }
                        ],
                    }
                )
                with self.assertRaisesRegex(ValueError, "preprocessed_control_map=true"):
                    translate_txt2img_request(normalized)

    def test_translate_z_image_turbo_accepts_explicit_preprocessed_depth_and_pose_maps_unchanged(self) -> None:
        for module in ("depth", "openpose"):
            with (
                self.subTest(module=module),
                mock.patch(
                    "rookieui.services.txt2img.discover_model_inventory",
                    return_value=self._z_image_turbo_inventory(),
                ),
                mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
            ):
                normalized = normalize_txt2img_request(
                    {
                        "prompt": "city skyline",
                        "profile": "z_image_turbo",
                        "controlnet_units": [
                            {
                                "enabled": True,
                                "module": module,
                                "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                                "image_asset": "prepared-control-map",
                                "preprocessed_control_map": True,
                            }
                        ],
                    }
                )

                workflow = translate_txt2img_request(normalized).workflow
                class_types = {node["class_type"] for node in workflow.values()}
                image_id = next(
                    node_id
                    for node_id, node in workflow.items()
                    if node["class_type"] == "RookieUILoadAssetImage"
                )
                qwen_control = next(
                    node for node in workflow.values() if node["class_type"] == "QwenImageDiffsynthControlnet"
                )
                get_size = next(node for node in workflow.values() if node["class_type"] == "GetImageSize")

                self.assertTrue(normalized.controlnet_units[0].preprocessed_control_map)
                self.assertEqual(normalized.controlnet_warning_codes, [])
                self.assertEqual(qwen_control["inputs"]["image"], [image_id, 0])
                self.assertEqual(get_size["inputs"]["image"], [image_id, 0])
                self.assertNotIn("Canny", class_types)
                self.assertNotIn("ImageScaleToTotalPixels", class_types)

    def test_translate_txt2img_request_rejects_unsupported_z_image_turbo_controlnet_module(self) -> None:
        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=self._z_image_turbo_inventory()),
            mock.patch("rookieui.services.controlnet.resolve_asset_path", return_value=Path(__file__)),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "z_image_turbo",
                    "controlnet_units": [
                        {
                            "enabled": True,
                            "module": "lineart",
                            "model": "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors",
                            "image_asset": "source-image",
                        }
                    ],
                }
            )

        with self.assertRaisesRegex(ValueError, "Unsupported Z-Image Turbo ControlNet module"):
            translate_txt2img_request(normalized)

    def test_normalize_txt2img_request_reports_adetailer_no_active_units(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "adetailer": {
                    "enabled": True,
                    "units": [{"enabled": True, "detector": "None"}],
                },
            }
        )

        self.assertIn("ADETAILER_NO_ACTIVE_UNITS", request.adetailer.warning_codes)
        self.assertEqual(request.adetailer.diagnostics["active_unit_count"], 0)

    def test_normalize_txt2img_request_reports_adetailer_custom_controlnet_without_model(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "adetailer": {
                    "enabled": True,
                    "units": [
                        {
                            "enabled": True,
                            "detector": "face_yolov8n.pt",
                            "controlnet": {"mode": "custom", "module": "none", "model": ""},
                        }
                    ],
                },
            }
        )

        self.assertIn("ADETAILER_CONTROLNET_CUSTOM_MODEL_MISSING", request.adetailer.warning_codes)
        self.assertTrue(request.adetailer.diagnostics["degraded"])

    def test_normalize_txt2img_request_rejects_unsupported_dtype_profile(self) -> None:
        with self.assertRaisesRegex(ValueError, "dtype_profile is unsupported"):
            normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "dtype_profile": "mystery-lowbit",
                }
            )

    def test_translate_txt2img_request_builds_lora_loader_when_selected(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "lora_name": "detail_tweaker.safetensors",
                "lora_strength_model": 0.8,
                "lora_strength_clip": 0.6,
            }
        )

        result = translate_txt2img_request(normalized).to_payload()

        self.assertEqual(result["normalized_request"]["lora_name"], "detail_tweaker.safetensors")
        self.assertEqual(result["workflow"]["90"]["class_type"], "LoraLoader")
        self.assertEqual(result["workflow"]["90"]["inputs"]["strength_model"], 0.8)
        self.assertEqual(result["workflow"]["90"]["inputs"]["strength_clip"], 0.6)
        self.assertEqual(result["workflow"]["5"]["inputs"]["model"], ["90", 0])

    def test_normalize_txt2img_request_extracts_inline_lora_from_prompt(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "city skyline <lora:detail_tweaker.safetensors:0.8>",
            }
        )

        self.assertEqual(normalized.prompt, "city skyline")
        self.assertEqual(normalized.lora_name, "")
        self.assertEqual(len(normalized.lora_activations), 1)
        self.assertEqual(normalized.lora_activations[0].name, "detail_tweaker.safetensors")
        self.assertEqual(normalized.lora_activations[0].strength_model, 0.8)
        self.assertEqual(normalized.lora_activations[0].strength_clip, 0.8)

    def test_translate_txt2img_request_loads_the_full_file_name_for_a_short_inline_lora(self) -> None:
        # A short name resolves only against a host list; the fallback inventory of a test process holds no LoRA.
        inventory = ModelInventorySnapshot(
            source="host",
            checkpoints=["SD15\\beautifulRealistic_v40.safetensors"],
            loras=["detail_tweaker.safetensors"],
            default_checkpoint="SD15\\beautifulRealistic_v40.safetensors",
            default_vae="Automatic",
            default_text_encoder="Automatic",
        )
        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=inventory):
            try:
                normalized = normalize_txt2img_request({"prompt": "city skyline <lora:detail_tweaker:0.8>"})
            except ValueError as exc:
                self.fail(str(exc))

        workflow = translate_txt2img_request(normalized).to_payload()["workflow"]

        loaders = [node["inputs"]["lora_name"] for node in workflow.values() if node["class_type"] == "LoraLoader"]
        self.assertEqual(loaders, ["detail_tweaker.safetensors"])

    def test_normalize_txt2img_request_exposes_prompt_semantics_and_warning_codes(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "hero AND villain BREAK [calm:chaos:0.4]",
            }
        )

        self.assertIn("PROMPT_AND_DETECTED", normalized.prompt_warning_codes)
        self.assertTrue(normalized.prompt_semantics["features"]["and_composition"])
        self.assertTrue(normalized.prompt_semantics["features"]["break_chunks"])
        self.assertTrue(normalized.prompt_semantics["features"]["prompt_scheduling"])
        self.assertEqual(len(normalized.prompt_semantics["branches"]), 2)

    def test_normalize_txt2img_request_exposes_alternate_prompt_scheduling_semantics(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "portrait [warm|cool] light",
                "steps": 4,
            }
        )

        self.assertIn("PROMPT_ALTERNATE_DETECTED", normalized.prompt_warning_codes)
        self.assertTrue(normalized.prompt_semantics["features"]["alternate_prompt_scheduling"])
        slices = normalized.prompt_semantics["branches"][0]["chunks"][0]["slices"]
        self.assertEqual([slice_item["text"] for slice_item in slices[:2]], ["portrait warm light", "portrait cool light"])
        self.assertEqual(len(slices), 4)

    def test_normalize_txt2img_request_canonicalizes_inventory_backed_embedding_tokens(self) -> None:
        fake_inventory = ModelInventorySnapshot(
            source="host",
            checkpoints=["SD15\\dreamshaper.safetensors"],
            vae=["Automatic"],
            text_encoders=["Automatic"],
            embeddings=["badhandv4.pt"],
            loras=[],
            default_checkpoint="SD15\\dreamshaper.safetensors",
            default_vae="Automatic",
            default_text_encoder="Automatic",
        )

        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=fake_inventory):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "portrait badhandv4 dramatic light",
                }
            )

        self.assertEqual(normalized.prompt, "portrait embedding:badhandv4.pt dramatic light")
        self.assertIn("PROMPT_EMBEDDING_DETECTED", normalized.prompt_warning_codes)
        self.assertTrue(normalized.prompt_semantics["features"]["embeddings_textual_inversion"])
        self.assertEqual(normalized.prompt_semantics["embeddings"][0]["canonical_token"], "embedding:badhandv4.pt")
        self.assertTrue(normalized.prompt_semantics["embeddings"][0]["exists"])

    def test_normalize_txt2img_request_clears_text_encoder_for_sd15(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "profile": "sd15",
                "text_encoder_name": "Qwen2.5-VL.safetensors",
            }
        )

        self.assertEqual(normalized.text_encoder_name, "")

    def test_normalize_txt2img_request_clears_text_encoder_for_sdxl_family(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "fashion editorial",
                "profile": "sdxl",
                "text_encoder_name": "Automatic",
            }
        )

        self.assertEqual(normalized.text_encoder_name, "")

    def test_normalize_txt2img_request_accepts_host_default_sentinels_on_live_inventory(self) -> None:
        fake_inventory = ModelInventorySnapshot(
            source="host",
            checkpoints=["SD15\\dreamshaper.safetensors"],
            vae=["SD15\\vae-ft-mse-840000.safetensors"],
            text_encoders=["clip_l.safetensors"],
            controlnet=[],
            default_checkpoint="SD15\\dreamshaper.safetensors",
            default_vae="SD15\\vae-ft-mse-840000.safetensors",
            default_text_encoder="clip_l.safetensors",
        )

        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=fake_inventory):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "profile": "sd15",
                    "checkpoint_name": "__host_default__",
                    "vae_name": "Automatic",
                    "text_encoder_name": "Automatic",
                }
            )

        self.assertEqual(normalized.checkpoint_name, "SD15\\dreamshaper.safetensors")
        self.assertEqual(normalized.vae_name, "SD15\\vae-ft-mse-840000.safetensors")
        self.assertEqual(normalized.text_encoder_name, "")

    def test_normalize_txt2img_request_keeps_adetailer_same_checkpoint_sentinel_for_sdxl_host_inventory(self) -> None:
        fake_inventory = ModelInventorySnapshot(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=["flux\\flux1-dev.safetensors"],
            vae=["sdxl_vae.safetensors"],
            text_encoders=["clip_l.safetensors"],
            controlnet=[],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="sdxl_vae.safetensors",
            default_text_encoder="clip_l.safetensors",
        )

        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=fake_inventory),
            mock.patch("rookieui.services.adetailer.discover_model_inventory", return_value=fake_inventory),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "sdxl",
                    "checkpoint_name": "SDXL\\realvisxl.safetensors",
                    "adetailer": {
                        "enabled": True,
                        "units": [
                            {
                                "enabled": True,
                                "detector": "face_yolov8n.pt",
                                "use_checkpoint": False,
                                "checkpoint_name": "__host_default__",
                            }
                        ],
                    },
                }
            )

        self.assertFalse(normalized.adetailer.units[0].use_checkpoint)
        self.assertEqual(normalized.adetailer.units[0].checkpoint_name, "Use same checkpoint")

    def test_normalize_txt2img_request_rejects_adetailer_checkpoint_override_on_flux(self) -> None:
        fake_inventory = ModelInventorySnapshot(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=["flux\\flux1-dev.safetensors", "lumina\\lumina2.safetensors"],
            vae=["flux_vae.safetensors"],
            text_encoders=["t5xxl.safetensors"],
            loras=["Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"],
            controlnet=[],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="flux_vae.safetensors",
            default_text_encoder="t5xxl.safetensors",
        )

        with (
            mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=fake_inventory),
            mock.patch("rookieui.services.adetailer.discover_model_inventory", return_value=fake_inventory),
        ):
            # Flux takes no ADetailer at all, so the profile rule refuses before the override rule.
            with self.assertRaisesRegex(ValueError, r"^ADetailer not available with Flux\.1 Dev FP8\.$"):
                normalize_txt2img_request(
                    {
                        "prompt": "fashion editorial",
                        "profile": "flux",
                        "checkpoint_name": "flux\\flux1-dev.safetensors",
                        "adetailer": {
                            "enabled": True,
                            "units": [
                                {
                                    "enabled": True,
                                    "detector": "face_yolov8n.pt",
                                    "use_checkpoint": True,
                                    "checkpoint_name": "flux\\flux1-dev.safetensors",
                                }
                            ],
                        },
                    }
                )

    def test_normalize_txt2img_request_keeps_text_encoder_for_flux_profile(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "fashion editorial",
                "profile": "flux",
                "text_encoder_name": "clip_g.safetensors",
            }
        )

        self.assertEqual(normalized.text_encoder_name, "clip_g.safetensors")

    def test_normalize_txt2img_request_accepts_template_lora_override_for_flux(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-dev.safetensors"],
                vae=["flux_vae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors"],
                loras=[
                    "Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors",
                    "Flux\\My-Custom-Flux-LoRA.safetensors",
                ],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux_vae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux",
                    "checkpoint_name": "flux/flux1-dev.safetensors",
                    "template_lora_name": "Flux/My-Custom-Flux-LoRA.safetensors",
                }
            )

        self.assertEqual(normalized.template_lora_name, "Flux\\My-Custom-Flux-LoRA.safetensors")

    def test_normalize_txt2img_request_uses_profile_aware_text_encoder_default_for_zit(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["lumina2.safetensors", "ZIT\\zImageTurboNSFW_21BF16AIO.safetensors"],
                vae=["qwen_image_vae.safetensors", "lumina_vae.safetensors"],
                text_encoders=["QwenImageTEModel_.safetensors", "LuminaTEModel.safetensors"],
                loras=[],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="qwen_image_vae.safetensors",
                default_text_encoder="QwenImageTEModel_.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "zit",
                    "checkpoint_name": "ZIT\\zImageTurboNSFW_21BF16AIO.safetensors",
                    "text_encoder_name": "",
                    "vae_name": "",
                }
            )

        self.assertEqual(normalized.text_encoder_name, "LuminaTEModel.safetensors")
        self.assertEqual(normalized.vae_name, "lumina_vae.safetensors")

    def test_normalize_txt2img_request_uses_profile_aware_text_encoder_default_for_ernie_image(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["ernie\\ernie-image.safetensors"],
                vae=["flux2-vae.safetensors", "ernie_vae.safetensors"],
                text_encoders=[
                    "Ministral3_3B_fp16.safetensors",
                    "ernie-image-prompt-enhancer.safetensors",
                    "QwenImageTEModel_.safetensors",
                ],
                loras=[],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="qwen_image_vae.safetensors",
                default_text_encoder="QwenImageTEModel_.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "ernie_image",
                    "checkpoint_name": "ernie/ernie-image.safetensors",
                    "text_encoder_name": "",
                    "vae_name": "",
                }
            )

        self.assertEqual(normalized.text_encoder_name, "Ministral3_3B_fp16.safetensors")
        self.assertEqual(normalized.aux_text_encoder_name, "ernie-image-prompt-enhancer.safetensors")
        self.assertEqual(normalized.vae_name, "flux2-vae.safetensors")

    def test_normalize_txt2img_request_uses_profile_aware_selectors_for_official_non_sd_templates(self) -> None:
        mocked_inventory = mock.Mock(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=[
                "flux\\flux1-dev.safetensors",
                "flux\\flux1-krea-dev_fp8_scaled.safetensors",
                "flux\\flux2_dev_fp8mixed.safetensors",
                "ideogram\\ideogram4_unconditional_fp8_scaled.safetensors",
                "ideogram\\ideogram4_fp8_scaled.safetensors",
                "krea\\krea2_turbo_fp8_scaled.safetensors",
                "qwen\\qwen_image_2512_fp8_e4m3fn.safetensors",
                "klein\\flux-2-klein-4b.safetensors",
                "klein\\flux-2-klein-base-4b.safetensors",
                "klein\\flux-2-klein-9b-fp8.safetensors",
                "klein\\flux-2-klein-base-9b-fp8.safetensors",
                "anima\\anima-preview3-base.safetensors",
                "chroma\\Chroma1-HD-fp8mixed.safetensors",
                "ernie\\ernie-image.safetensors",
                "ernie\\ernie-image-turbo.safetensors",
                "hidream\\hidream_i1_dev_fp8.safetensors",
                "hidream\\hidream_i1_fast_fp8.safetensors",
                "hidream\\hidream_i1_full_fp8.safetensors",
                "longcat\\longcat_image_bf16.safetensors",
                "zimage\\z_image_bf16.safetensors",
                "zimage\\z_image_turbo_bf16.safetensors",
            ],
            vae=[
                "qwen_image_vae.safetensors",
                "ae.safetensors",
                "flux2-vae.safetensors",
                "full_encoder_small_decoder.safetensors",
            ],
            text_encoders=[
                "clip_l.safetensors",
                "clip_l_hidream.safetensors",
                "clip_g_hidream.safetensors",
                "ernie-image-prompt-enhancer.safetensors",
                "llama_3.1_8b_instruct_fp8_scaled.safetensors",
                "ministral-3-3b.safetensors",
                "mistral_3_small_flux2_bf16.safetensors",
                "qwen3vl_4b_fp8_scaled.safetensors",
                "qwen3vl_8b_fp8_scaled.safetensors",
                "qwen_2.5_vl_7b_fp8_scaled.safetensors",
                "qwen_3_06b_base.safetensors",
                "qwen_3_4b.safetensors",
                "qwen_3_8b_fp8mixed.safetensors",
                "t5xxl_fp16.safetensors",
                "t5xxl_fp8_e4m3fn_scaled.safetensors",
            ],
            loras=[
                "Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors",
                "Krea\\krea2_darkbrush.safetensors",
                "Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors",
            ],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="qwen_image_vae.safetensors",
            default_text_encoder="qwen_2.5_vl_7b_fp8_scaled.safetensors",
            controlnet=[],
        )
        expectations = {
            "flux": ("flux\\flux1-dev.safetensors", "clip_l.safetensors|t5xxl_fp16.safetensors", "ae.safetensors"),
            "flux_krea_dev": (
                "flux\\flux1-krea-dev_fp8_scaled.safetensors",
                "clip_l.safetensors|t5xxl_fp16.safetensors",
                "ae.safetensors",
            ),
            "flux2_dev": (
                "flux\\flux2_dev_fp8mixed.safetensors",
                "mistral_3_small_flux2_bf16.safetensors",
                "full_encoder_small_decoder.safetensors",
            ),
            "qwen_image": (
                "qwen\\qwen_image_2512_fp8_e4m3fn.safetensors",
                "qwen_2.5_vl_7b_fp8_scaled.safetensors",
                "qwen_image_vae.safetensors",
            ),
            "ideogram4": (
                "ideogram\\ideogram4_fp8_scaled.safetensors",
                "qwen3vl_8b_fp8_scaled.safetensors",
                "flux2-vae.safetensors",
            ),
            "krea2_turbo": (
                "krea\\krea2_turbo_fp8_scaled.safetensors",
                "qwen3vl_4b_fp8_scaled.safetensors",
                "qwen_image_vae.safetensors",
            ),
            "klein_4b": ("klein\\flux-2-klein-base-4b.safetensors", "qwen_3_4b.safetensors", "flux2-vae.safetensors"),
            "klein_9b": (
                "klein\\flux-2-klein-base-9b-fp8.safetensors",
                "qwen_3_8b_fp8mixed.safetensors",
                "full_encoder_small_decoder.safetensors",
            ),
            "anima": ("anima\\anima-preview3-base.safetensors", "qwen_3_06b_base.safetensors", "qwen_image_vae.safetensors"),
            "chroma": ("chroma\\Chroma1-HD-fp8mixed.safetensors", "t5xxl_fp8_e4m3fn_scaled.safetensors", "ae.safetensors"),
            "ernie_image": ("ernie\\ernie-image.safetensors", "ministral-3-3b.safetensors", "flux2-vae.safetensors"),
            "ernie_image_turbo": ("ernie\\ernie-image-turbo.safetensors", "ministral-3-3b.safetensors", "flux2-vae.safetensors"),
            "hidream_i1_dev_fp8": (
                "hidream\\hidream_i1_dev_fp8.safetensors",
                "clip_l_hidream.safetensors|clip_g_hidream.safetensors|"
                "t5xxl_fp8_e4m3fn_scaled.safetensors|llama_3.1_8b_instruct_fp8_scaled.safetensors",
                "ae.safetensors",
            ),
            "hidream_i1_fast": (
                "hidream\\hidream_i1_fast_fp8.safetensors",
                "clip_l_hidream.safetensors|clip_g_hidream.safetensors|"
                "t5xxl_fp8_e4m3fn_scaled.safetensors|llama_3.1_8b_instruct_fp8_scaled.safetensors",
                "ae.safetensors",
            ),
            "hidream_i1_full": (
                "hidream\\hidream_i1_full_fp8.safetensors",
                "clip_l_hidream.safetensors|clip_g_hidream.safetensors|"
                "t5xxl_fp8_e4m3fn_scaled.safetensors|llama_3.1_8b_instruct_fp8_scaled.safetensors",
                "ae.safetensors",
            ),
            "longcat_image": ("longcat\\longcat_image_bf16.safetensors", "qwen_2.5_vl_7b_fp8_scaled.safetensors", "ae.safetensors"),
            "z_image": ("zimage\\z_image_bf16.safetensors", "qwen_3_4b.safetensors", "ae.safetensors"),
            "z_image_turbo": ("zimage\\z_image_turbo_bf16.safetensors", "qwen_3_4b.safetensors", "ae.safetensors"),
        }
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mocked_inventory,
        ):
            for profile_id, (expected_checkpoint, expected_text_encoder, expected_vae) in expectations.items():
                with self.subTest(profile_id=profile_id):
                    normalized = normalize_txt2img_request(
                        {
                            "prompt": "matrix smoke",
                            "profile": profile_id,
                            "checkpoint_name": expected_checkpoint,
                            "text_encoder_name": "",
                            "vae_name": "",
                        }
                    )
                    self.assertEqual(normalized.checkpoint_name, expected_checkpoint)
                    self.assertEqual(normalized.text_encoder_name, expected_text_encoder)
                    self.assertEqual(normalized.vae_name, expected_vae)
                    if profile_id == "flux":
                        self.assertFalse(normalized.template_lora_enabled)
                        self.assertEqual(normalized.template_lora_name, "")
                    if profile_id == "flux_krea_dev":
                        self.assertEqual(normalized.template_lora_name, "")
                    if profile_id == "flux2_dev":
                        self.assertFalse(normalized.template_lora_enabled)
                        self.assertEqual(normalized.template_lora_name, "")
                        self.assertEqual(normalized.flux_guidance, 4.0)
                    if profile_id == "ideogram4":
                        self.assertEqual(normalized.steps, 20)
                        self.assertEqual(normalized.cfg_scale, 7.0)
                        self.assertEqual(normalized.sampler_name, "euler")
                        self.assertEqual(normalized.scheduler_name, "ideogram4")
                    if profile_id == "krea2_turbo":
                        self.assertEqual(normalized.steps, 8)
                        self.assertEqual(normalized.cfg_scale, 1.0)
                        self.assertEqual(normalized.sampler_name, "euler")
                        self.assertEqual(normalized.scheduler_name, "simple")
                        self.assertFalse(normalized.template_lora_enabled)
                        self.assertEqual(normalized.template_lora_name, "")
                    if profile_id in {"ernie_image", "ernie_image_turbo"}:
                        self.assertEqual(normalized.aux_text_encoder_name, "ernie-image-prompt-enhancer.safetensors")
                    if profile_id == "ernie_image":
                        self.assertEqual(normalized.steps, 20)
                    if profile_id == "qwen_image":
                        self.assertEqual(
                            normalized.template_lora_name,
                            "Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors",
                        )
                        self.assertEqual(normalized.steps, 50)
                        self.assertEqual(normalized.cfg_scale, 4.0)
                        self.assertEqual(normalized.shift, 3.1)

    def test_normalize_txt2img_request_accepts_template_lora_override_for_qwen_image(self) -> None:
        mocked_inventory = mock.Mock(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=["qwen\\qwen_image_2512_fp8_e4m3fn.safetensors"],
            vae=["qwen_image_vae.safetensors"],
            text_encoders=["qwen_2.5_vl_7b_fp8_scaled.safetensors"],
            loras=[
                "Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors",
                "Qwen-image\\My-Custom-Qwen-Image-LoRA.safetensors",
            ],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="qwen_image_vae.safetensors",
            default_text_encoder="qwen_2.5_vl_7b_fp8_scaled.safetensors",
            controlnet=[],
        )

        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=mocked_inventory):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "matrix smoke",
                    "profile": "qwen_image",
                    "checkpoint_name": "qwen/qwen_image_2512_fp8_e4m3fn.safetensors",
                    "text_encoder_name": "qwen_2.5_vl_7b_fp8_scaled.safetensors",
                    "vae_name": "qwen_image_vae.safetensors",
                    "template_lora_name": "Qwen-image/My-Custom-Qwen-Image-LoRA.safetensors",
                }
            )

        self.assertEqual(
            normalized.template_lora_name,
            "Qwen-image\\My-Custom-Qwen-Image-LoRA.safetensors",
        )

    def test_missing_official_template_lora_warns_and_allows_txt2img_generation(self) -> None:
        cases = [
            (
                "qwen_image",
                "qwen\\qwen_image_2512_fp8_e4m3fn.safetensors",
                "qwen_2.5_vl_7b_fp8_scaled.safetensors",
                "qwen_image_vae.safetensors",
            ),
        ]

        for profile_id, checkpoint_name, text_encoder_name, vae_name in cases:
            with self.subTest(profile_id=profile_id):
                mocked_inventory = mock.Mock(
                    source="host",
                    checkpoints=["SDXL\\realvisxl.safetensors"],
                    diffusion_models=[checkpoint_name],
                    vae=[vae_name],
                    text_encoders=text_encoder_name.split("|"),
                    loras=[],
                    default_checkpoint="SDXL\\realvisxl.safetensors",
                    default_vae=vae_name,
                    default_text_encoder=text_encoder_name.split("|")[0],
                    controlnet=[],
                )

                with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=mocked_inventory):
                    normalized = normalize_txt2img_request(
                        {
                            "prompt": "matrix smoke",
                            "profile": profile_id,
                            "checkpoint_name": checkpoint_name,
                            "text_encoder_name": "",
                            "vae_name": vae_name,
                        }
                    )

                self.assertEqual(normalized.template_lora_name, "")
                self.assertIn("TEMPLATE_LORA_MISSING", normalized.prompt_warning_codes)
                warning_text = "\n".join(normalized.prompt_warnings)
                self.assertIn("<lora:model_name:1>", warning_text)
                workflow = translate_txt2img_request(normalized).to_payload()["workflow"]
                lora_nodes = [node for node in workflow.values() if node["class_type"] == "LoraLoaderModelOnly"]
                self.assertEqual(lora_nodes, [])

    def test_flux_has_no_official_template_lora_so_none_is_missing(self) -> None:
        mocked_inventory = mock.Mock(
            source="host",
            checkpoints=["SDXL\\realvisxl.safetensors"],
            diffusion_models=["Flux\\flux1-dev.safetensors"],
            vae=["ae.safetensors"],
            text_encoders=["clip_l.safetensors", "t5xxl_fp8_e4m3fn.safetensors"],
            loras=[],
            default_checkpoint="SDXL\\realvisxl.safetensors",
            default_vae="ae.safetensors",
            default_text_encoder="clip_l.safetensors",
            controlnet=[],
        )

        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=mocked_inventory):
            normalized = normalize_txt2img_request({"prompt": "matrix smoke", "profile": "flux"})

        self.assertEqual(normalized.template_lora_name, "")
        self.assertNotIn("TEMPLATE_LORA_MISSING", normalized.prompt_warning_codes)
        workflow = translate_txt2img_request(normalized).to_payload()["workflow"]
        self.assertEqual([node for node in workflow.values() if node["class_type"] == "LoraLoaderModelOnly"], [])

    def test_translate_txt2img_request_chains_inline_and_selected_loras(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "city skyline <lora:detail_tweaker.safetensors:0.8> <lora:cinematic_helper.safetensors:0.5>",
                "lora_name": "hero_boost.safetensors",
                "lora_strength_model": 0.7,
                "lora_strength_clip": 0.6,
            }
        )

        result = translate_txt2img_request(normalized).to_payload()

        self.assertEqual(result["workflow"]["90"]["class_type"], "LoraLoader")
        self.assertEqual(result["workflow"]["90"]["inputs"]["lora_name"], "detail_tweaker.safetensors")
        self.assertEqual(result["workflow"]["91"]["inputs"]["lora_name"], "cinematic_helper.safetensors")
        self.assertEqual(result["workflow"]["92"]["inputs"]["lora_name"], "hero_boost.safetensors")
        self.assertEqual(result["workflow"]["5"]["inputs"]["model"], ["92", 0])

    def test_translate_txt2img_request_compiles_prompt_semantics_for_sd15(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "hero AND villain BREAK [calm:chaos:0.4]",
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}
        self.assertIn("ConditioningCombine", class_types)
        self.assertIn("ConditioningSetTimestepRange", class_types)

        encoder_nodes = [
            node
            for node in result["workflow"].values()
            if node["class_type"] == "RookieUIA1111CLIPTextEncode"
            and str(node["inputs"].get("text") or "").strip()
        ]
        self.assertTrue(encoder_nodes)
        self.assertTrue(all(node["inputs"].get("a1111_engine") == "text_only" for node in encoder_nodes))

    def test_translate_txt2img_request_compiles_prompt_semantics_for_sdxl(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "[sunny:storm:0.5] fashion editorial",
                "profile": "pony",
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}
        self.assertIn("RookieUIA1111CLIPTextEncodeSDXL", class_types)
        self.assertIn("ConditioningSetTimestepRange", class_types)

        encoder_nodes = [
            node
            for node in result["workflow"].values()
            if node["class_type"] == "RookieUIA1111CLIPTextEncodeSDXL"
            and str(node["inputs"].get("text_g") or "").strip()
        ]
        self.assertTrue(encoder_nodes)
        self.assertTrue(all(node["inputs"].get("a1111_engine") == "text_only" for node in encoder_nodes))

    def test_translate_txt2img_request_compiles_alternate_prompt_scheduling(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "portrait [warm|cool] light",
                "steps": 4,
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}

        self.assertIn("ConditioningCombine", class_types)
        self.assertIn("ConditioningSetTimestepRange", class_types)

    def test_translate_txt2img_request_passes_canonical_embedding_tokens_to_sd_family_encoder(self) -> None:
        fake_inventory = ModelInventorySnapshot(
            source="host",
            checkpoints=["SD15\\dreamshaper.safetensors"],
            vae=["Automatic"],
            text_encoders=["Automatic"],
            embeddings=["badhandv4.pt"],
            loras=[],
            default_checkpoint="SD15\\dreamshaper.safetensors",
            default_vae="Automatic",
            default_text_encoder="Automatic",
        )

        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=fake_inventory):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "portrait badhandv4 dramatic light",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        encoder_nodes = [
            node
            for node in result["workflow"].values()
            if node["class_type"] == "RookieUIA1111CLIPTextEncode"
        ]

        self.assertTrue(encoder_nodes)
        self.assertTrue(
            any(node["inputs"]["text"] == "portrait embedding:badhandv4.pt dramatic light" for node in encoder_nodes)
        )

    def test_translate_txt2img_request_uses_legacy_roll_back_switch(self) -> None:
        with mock.patch.dict("os.environ", {"ROOKIEUI_PROMPT_DSL_LEGACY": "1"}, clear=False):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "hero AND villain BREAK [calm:chaos:0.4]",
                }
            )
            result = translate_txt2img_request(normalized).to_payload()

        class_types = {node["class_type"] for node in result["workflow"].values()}
        self.assertNotIn("ConditioningCombine", class_types)
        self.assertNotIn("ConditioningSetTimestepRange", class_types)
        self.assertIn("PROMPT_LEGACY_FALLBACK_ENABLED", result["normalized_request"]["prompt_warning_codes"])

    def test_translate_txt2img_request_keeps_node_ids_unique_with_hires_and_loras(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "city skyline <lora:detail_tweaker.safetensors:0.8> <lora:cinematic_helper.safetensors:0.5>",
                "lora_name": "hero_boost.safetensors",
                "lora_strength_model": 0.7,
                "lora_strength_clip": 0.6,
                "hires_enabled": True,
                "hires_steps": 12,
                "hires_scale": 1.8,
                "hires_denoise": 0.4,
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]

        self.assertEqual(len(workflow), len(set(workflow.keys())))
        self.assertEqual(workflow["90"]["class_type"], "LoraLoader")
        self.assertEqual(workflow["91"]["class_type"], "LoraLoader")
        self.assertEqual(workflow["92"]["class_type"], "LoraLoader")
        self.assertEqual(workflow["7"]["class_type"], "KSampler")
        self.assertEqual(workflow["7"]["inputs"]["model"], ["92", 0])

    def test_normalize_txt2img_request_uses_sdxl_profile_defaults(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "studio portrait",
                "profile": "illustrious",
            }
        )

        self.assertEqual(request.base_family, "sdxl")
        self.assertEqual(request.width, 1024)
        self.assertEqual(request.height, 1024)
        self.assertEqual(request.scheduler_name, "karras")
        self.assertEqual(request.clip_skip, 1)

    def test_normalize_txt2img_request_preserves_multiline_prompt_and_normalizes_selectors(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "  masterpiece\r\ncity skyline\x00  ",
                "negative_prompt": "  blurry\r\nlowres  ",
                "checkpoint_name": "sdxl\\pony\\pony.safetensors",
            }
        )

        self.assertEqual(request.prompt, "masterpiece\ncity skyline")
        self.assertEqual(request.negative_prompt, "blurry\nlowres")
        self.assertEqual(request.checkpoint_name, "sdxl/pony/pony.safetensors")

    def test_normalize_txt2img_request_resolves_host_checkpoint_selector(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SD15\\beautifulRealistic_v40.safetensors"],
                vae=["Automatic"],
                text_encoders=["Automatic"],
                loras=[],
                default_checkpoint="SD15\\beautifulRealistic_v40.safetensors",
                default_vae="Automatic",
                default_text_encoder="Automatic",
            ),
        ):
            request = normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "checkpoint_name": "SD15/beautifulRealistic_v40.safetensors",
                }
            )

        self.assertEqual(request.checkpoint_name, "SD15\\beautifulRealistic_v40.safetensors")

    def test_flux_dev_takes_no_template_lora_by_default(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-dev.safetensors"],
                vae=["flux_vae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors"],
                loras=["Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux_vae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            request = normalize_txt2img_request({"prompt": "fashion editorial", "profile": "flux"})

        self.assertFalse(request.template_lora_enabled)
        self.assertEqual(request.template_lora_name, "")
        workflow = translate_txt2img_request(request).to_payload()["workflow"]
        self.assertNotIn("LoraLoaderModelOnly", {node["class_type"] for node in workflow.values()})

    def test_normalize_txt2img_request_resolves_profile_mapped_diffusion_model_selector(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-dev.safetensors"],
                vae=["flux_vae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors", "flux_text_encoder.safetensors"],
                loras=["Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux_vae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            request = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux",
                    "checkpoint_name": "flux/flux1-dev.safetensors",
                }
            )

        self.assertEqual(request.checkpoint_name, "flux\\flux1-dev.safetensors")
        self.assertEqual(request.primary_model_category, "diffusion_models")
        self.assertEqual(request.vae_name, "flux_vae.safetensors")
        self.assertEqual(request.text_encoder_name, "clip_l.safetensors|t5xxl_fp16.safetensors")
        self.assertEqual(request.template_lora_name, "")

    def test_translate_txt2img_request_uses_unet_loader_for_diffusion_model_category(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-dev.safetensors"],
                vae=["flux_vae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors"],
                loras=["Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux_vae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux",
                    "checkpoint_name": "flux/flux1-dev.safetensors",
                    "vae_name": "flux_vae.safetensors",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}
        self.assertIn("UNETLoader", class_types)
        self.assertIn("DualCLIPLoader", class_types)
        self.assertIn("VAELoader", class_types)
        self.assertNotIn("LoraLoaderModelOnly", class_types)
        self.assertIn("CLIPTextEncode", class_types)
        self.assertIn("ConditioningZeroOut", class_types)
        self.assertNotIn("RookieUIA1111CLIPTextEncode", class_types)
        self.assertNotIn("CLIPTextEncodeSDXL", class_types)
        self.assertNotIn("CheckpointLoaderSimple", class_types)

    def test_translate_txt2img_request_builds_flux_krea_dev_without_template_lora(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-krea-dev_fp8_scaled.safetensors"],
                vae=["ae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors"],
                loras=["Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="ae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux_krea_dev",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}
        sampler_node = next(node for node in result["workflow"].values() if node["class_type"] == "KSampler")

        self.assertEqual(result["workflow_kind"], "txt2img-flux_krea_dev")
        self.assertEqual(normalized.checkpoint_name, "flux\\flux1-krea-dev_fp8_scaled.safetensors")
        self.assertEqual(normalized.template_lora_name, "")
        self.assertIn("DualCLIPLoader", class_types)
        self.assertIn("EmptySD3LatentImage", class_types)
        self.assertNotIn("LoraLoaderModelOnly", class_types)
        self.assertEqual(sampler_node["inputs"]["steps"], 20)
        self.assertEqual(sampler_node["inputs"]["cfg"], 1.0)

    def test_translate_txt2img_request_builds_flux2_dev_base_without_installed_turbo_lora(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._flux2_dev_inventory(),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux2_dev",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        class_types = {node["class_type"] for node in workflow.values()}
        clip_node = next(node for node in workflow.values() if node["class_type"] == "CLIPLoader")
        guidance_node = next(node for node in workflow.values() if node["class_type"] == "FluxGuidance")
        scheduler_node = next(node for node in workflow.values() if node["class_type"] == "Flux2Scheduler")
        latent_node = next(node for node in workflow.values() if node["class_type"] == "EmptyFlux2LatentImage")

        self.assertEqual(result["workflow_kind"], "txt2img-flux2_dev")
        self.assertEqual(normalized.checkpoint_name, "flux\\flux2_dev_fp8mixed.safetensors")
        self.assertEqual(normalized.text_encoder_name, "mistral_3_small_flux2_bf16.safetensors")
        self.assertEqual(normalized.vae_name, "full_encoder_small_decoder.safetensors")
        self.assertFalse(normalized.template_lora_enabled)
        self.assertEqual(normalized.template_lora_name, "")
        self.assertIn("BasicGuider", class_types)
        self.assertIn("RandomNoise", class_types)
        self.assertIn("KSamplerSelect", class_types)
        self.assertIn("SamplerCustomAdvanced", class_types)
        self.assertNotIn("KSampler", class_types)
        self.assertNotIn("LoraLoaderModelOnly", class_types)
        self.assertEqual(clip_node["inputs"]["type"], "flux2")
        self.assertEqual(guidance_node["inputs"]["guidance"], 4.0)
        self.assertEqual(scheduler_node["inputs"]["steps"], 20)
        self.assertEqual(latent_node["inputs"]["width"], 1024)
        self.assertEqual(latent_node["inputs"]["height"], 1024)

    def test_specialized_txt2img_metadata_omits_ignored_scheduler_and_negative_prompt(self) -> None:
        scenarios = (
            ("flux2_dev", self._flux2_dev_inventory(), "flux2"),
            ("ideogram4", self._ideogram4_inventory(), "ideogram4"),
        )

        for profile, inventory, expected_scheduler in scenarios:
            with self.subTest(profile=profile):
                with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=inventory):
                    normalized = normalize_txt2img_request(
                        {
                            "prompt": "fashion editorial",
                            "negative_prompt": "ignored private note",
                            "profile": profile,
                            "checkpoint_name": "",
                            "vae_name": "",
                            "text_encoder_name": "",
                            "scheduler_name": "karras",
                        }
                    )

                result = translate_txt2img_request(normalized).to_payload()
                class_types = [node["class_type"] for node in result["workflow"].values()]
                parameters = result["generation_metadata"]["parameters"]
                structured = result["generation_metadata"]["extra_pnginfo"]["rookieui"]

                self.assertEqual(normalized.negative_prompt, "")
                self.assertEqual(normalized.scheduler_name, expected_scheduler)
                self.assertNotIn("Negative prompt:", parameters)
                self.assertNotIn("Schedule type:", parameters)
                self.assertEqual(structured["scheduler_control_mode"], expected_scheduler)
                self.assertEqual(structured["negative_prompt_mode"], "unused" if profile == "flux2_dev" else "zeroed")
                self.assertEqual(structured["scheduler_name"], expected_scheduler)
                self.assertIn("IGNORED_NEGATIVE_PROMPT", normalized.parameter_warning_codes)
                self.assertIn("IGNORED_GENERIC_SCHEDULER", normalized.parameter_warning_codes)
                self.assertEqual(class_types.count("CLIPTextEncode"), 1)
                self.assertEqual(class_types.count("ConditioningZeroOut"), 1 if profile == "ideogram4" else 0)
                self.assertIn("BasicGuider" if profile == "flux2_dev" else "DualModelGuider", class_types)

    def test_translate_flux2_dev_preserves_explicit_zero_guidance(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._flux2_dev_inventory(),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux2_dev",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "flux_guidance": 0.0,
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        guidance_node = next(node for node in result["workflow"].values() if node["class_type"] == "FluxGuidance")

        self.assertEqual(normalized.flux_guidance, 0.0)
        self.assertEqual(guidance_node["inputs"]["guidance"], 0.0)
        self.assertEqual(result["normalized_request"]["flux_guidance"], 0.0)

    def test_translate_flux2_dev_preserves_guidance_boundary_matrix_and_default(self) -> None:
        scenarios = (
            ("zero", 0.0, 0.0),
            ("minimum_positive", 0.001, 0.001),
            ("missing_default", None, 4.0),
            ("maximum", 20.0, 20.0),
        )

        for label, supplied, expected in scenarios:
            with self.subTest(label=label):
                request_payload = {
                    "prompt": "fashion editorial",
                    "profile": "flux2_dev",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                }
                if supplied is not None:
                    request_payload["flux_guidance"] = supplied
                with mock.patch(
                    "rookieui.services.txt2img.discover_model_inventory",
                    return_value=self._flux2_dev_inventory(),
                ):
                    normalized = normalize_txt2img_request(request_payload)

                result = translate_txt2img_request(normalized).to_payload()
                guidance_node = next(
                    node for node in result["workflow"].values() if node["class_type"] == "FluxGuidance"
                )

                self.assertEqual(normalized.flux_guidance, expected)
                self.assertEqual(guidance_node["inputs"]["guidance"], expected)
                self.assertEqual(result["normalized_request"]["flux_guidance"], expected)

    def test_translate_flux2_dev_turbo_couples_lora_and_eight_steps(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._flux2_dev_inventory(),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "flux2_dev",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "steps": 20,
                    "template_lora_enabled": True,
                }
            )

        workflow = translate_txt2img_request(normalized).workflow
        lora_node = next(node for node in workflow.values() if node["class_type"] == "LoraLoaderModelOnly")
        scheduler_node = next(node for node in workflow.values() if node["class_type"] == "Flux2Scheduler")
        self.assertTrue(normalized.template_lora_enabled)
        self.assertEqual(normalized.steps, 8)
        self.assertEqual(lora_node["inputs"]["lora_name"], "Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors")
        self.assertEqual(lora_node["inputs"]["strength_model"], 1.0)
        self.assertEqual(scheduler_node["inputs"]["steps"], 8)

    def test_translate_txt2img_request_builds_ideogram4_dual_model_graph(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._ideogram4_inventory(),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "precise product poster",
                    "negative_prompt": "ignored by official local graph",
                    "profile": "ideogram4",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "seed": 123456,
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        class_types = {node["class_type"] for node in workflow.values()}
        unet_nodes = [node for node in workflow.values() if node["class_type"] == "UNETLoader"]
        clip_node = next(node for node in workflow.values() if node["class_type"] == "CLIPLoader")
        zero_node_id, zero_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "ConditioningZeroOut"
        )
        cfg_override_id, cfg_override = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "CFGOverride"
        )
        guider_id, guider_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "DualModelGuider"
        )
        scheduler_node = next(node for node in workflow.values() if node["class_type"] == "Ideogram4Scheduler")
        latent_node = next(node for node in workflow.values() if node["class_type"] == "EmptyFlux2LatentImage")
        sampler_node = next(node for node in workflow.values() if node["class_type"] == "SamplerCustomAdvanced")

        self.assertEqual(result["workflow_kind"], "txt2img-ideogram4")
        self.assertEqual(normalized.checkpoint_name, "ideogram\\ideogram4_fp8_scaled.safetensors")
        self.assertEqual(
            normalized.ideogram_unconditional_model_name,
            "ideogram\\ideogram4_unconditional_fp8_scaled.safetensors",
        )
        self.assertEqual(normalized.ideogram_mode, "default")
        self.assertEqual(normalized.text_encoder_name, "qwen3vl_8b_fp8_scaled.safetensors")
        self.assertEqual(normalized.vae_name, "flux2-vae.safetensors")
        self.assertEqual(len(unet_nodes), 2)
        self.assertEqual(
            {node["inputs"]["unet_name"] for node in unet_nodes},
            {
                "ideogram\\ideogram4_fp8_scaled.safetensors",
                "ideogram\\ideogram4_unconditional_fp8_scaled.safetensors",
            },
        )
        unconditional_unet_id = next(
            node_id
            for node_id, node in workflow.items()
            if node["class_type"] == "UNETLoader"
            and node["inputs"]["unet_name"] == "ideogram\\ideogram4_unconditional_fp8_scaled.safetensors"
        )
        self.assertEqual(clip_node["inputs"]["type"], "ideogram4")
        self.assertIn("RandomNoise", class_types)
        self.assertIn("KSamplerSelect", class_types)
        self.assertIn("SamplerCustomAdvanced", class_types)
        self.assertNotIn("KSampler", class_types)
        self.assertEqual(cfg_override["inputs"]["cfg"], 3.0)
        self.assertEqual(cfg_override["inputs"]["start_percent"], 0.7)
        self.assertEqual(cfg_override["inputs"]["end_percent"], 1.0)
        self.assertEqual(guider_node["inputs"]["model"], [cfg_override_id, 0])
        self.assertEqual(guider_node["inputs"]["model_negative"], [unconditional_unet_id, 0])
        self.assertEqual(guider_node["inputs"]["negative"], [zero_node_id, 0])
        self.assertEqual(guider_node["inputs"]["cfg"], 7.0)
        self.assertEqual(scheduler_node["inputs"]["steps"], 20)
        self.assertEqual(scheduler_node["inputs"]["width"], 1024)
        self.assertEqual(scheduler_node["inputs"]["height"], 1024)
        self.assertEqual(scheduler_node["inputs"]["mu"], 0.0)
        self.assertEqual(scheduler_node["inputs"]["std"], 1.75)
        self.assertEqual(latent_node["inputs"]["width"], 1024)
        self.assertEqual(latent_node["inputs"]["height"], 1024)
        self.assertEqual(sampler_node["inputs"]["guider"], [guider_id, 0])
        self.assertEqual(zero_node["inputs"]["conditioning"], guider_node["inputs"]["positive"])

    def test_normalize_ideogram4_rejects_missing_unconditional_model_before_translation(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._ideogram4_inventory(include_unconditional=False),
        ):
            with self.assertRaisesRegex(
                ValueError,
                "Ideogram v4 unconditional model is missing from the host diffusion_models inventory",
            ):
                normalize_txt2img_request(
                    {
                        "prompt": "precise product poster",
                        "profile": "ideogram4",
                        "checkpoint_name": "",
                        "vae_name": "",
                        "text_encoder_name": "",
                    }
                )

    def test_translate_ideogram4_modes_own_exact_scheduler_tuple(self) -> None:
        cases = {
            "quality": (48, 0.0, 1.5),
            "default": (20, 0.0, 1.75),
            "turbo": (12, 0.5, 1.75),
        }
        for mode, expected in cases.items():
            with self.subTest(mode=mode), mock.patch(
                "rookieui.services.txt2img.discover_model_inventory",
                return_value=self._ideogram4_inventory(),
            ):
                normalized = normalize_txt2img_request(
                    {
                        "prompt": "precise product poster",
                        "profile": "ideogram4",
                        "checkpoint_name": "",
                        "vae_name": "",
                        "text_encoder_name": "",
                        "steps": 99,
                        "ideogram_mode": mode,
                    }
                )
                workflow = translate_txt2img_request(normalized).workflow
                scheduler = next(
                    node for node in workflow.values() if node["class_type"] == "Ideogram4Scheduler"
                )
                self.assertEqual(normalized.ideogram_mode, mode)
                self.assertEqual(normalized.steps, expected[0])
                self.assertEqual(
                    (scheduler["inputs"]["steps"], scheduler["inputs"]["mu"], scheduler["inputs"]["std"]),
                    expected,
                )

    def test_normalize_ideogram4_rejects_unsupported_mode(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._ideogram4_inventory(),
        ):
            with self.assertRaisesRegex(ValueError, "ideogram_mode must be one of"):
                normalize_txt2img_request(
                    {
                        "prompt": "precise product poster",
                        "profile": "ideogram4",
                        "checkpoint_name": "",
                        "vae_name": "",
                        "text_encoder_name": "",
                        "ideogram_mode": "custom",
                    }
                )

    def test_translate_txt2img_request_builds_krea2_turbo_ksampler_graph_without_synthetic_lora(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._krea2_turbo_inventory(),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "painted fashion editorial",
                    "negative_prompt": "ignored by zeroed local graph",
                    "profile": "krea2_turbo",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "seed": 654321,
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        class_types = {node["class_type"] for node in workflow.values()}
        unet_node = next(node for node in workflow.values() if node["class_type"] == "UNETLoader")
        clip_node = next(node for node in workflow.values() if node["class_type"] == "CLIPLoader")
        vae_node = next(node for node in workflow.values() if node["class_type"] == "VAELoader")
        zero_node_id, zero_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "ConditioningZeroOut"
        )
        latent_node = next(node for node in workflow.values() if node["class_type"] == "EmptyLatentImage")
        sampler_node = next(node for node in workflow.values() if node["class_type"] == "KSampler")

        self.assertEqual(result["workflow_kind"], "txt2img-krea2_turbo")
        self.assertEqual(normalized.checkpoint_name, "krea\\krea2_turbo_fp8_scaled.safetensors")
        self.assertEqual(normalized.text_encoder_name, "qwen3vl_4b_fp8_scaled.safetensors")
        self.assertEqual(normalized.vae_name, "qwen_image_vae.safetensors")
        self.assertEqual(normalized.template_lora_name, "")
        self.assertEqual(unet_node["inputs"]["unet_name"], "krea\\krea2_turbo_fp8_scaled.safetensors")
        self.assertEqual(clip_node["inputs"]["type"], "krea2")
        self.assertEqual(clip_node["inputs"]["clip_name"], "qwen3vl_4b_fp8_scaled.safetensors")
        self.assertEqual(vae_node["inputs"]["vae_name"], "qwen_image_vae.safetensors")
        self.assertIn("CLIPTextEncode", class_types)
        self.assertIn("ConditioningZeroOut", class_types)
        self.assertIn("EmptyLatentImage", class_types)
        self.assertIn("KSampler", class_types)
        self.assertNotIn("LoraLoaderModelOnly", class_types)
        self.assertNotIn("SamplerCustomAdvanced", class_types)
        self.assertNotIn("Ideogram4Scheduler", class_types)
        self.assertNotIn("DualModelGuider", class_types)
        self.assertNotIn("CFGOverride", class_types)
        self.assertEqual(latent_node["inputs"]["width"], 1024)
        self.assertEqual(latent_node["inputs"]["height"], 1024)
        self.assertEqual(sampler_node["inputs"]["seed"], normalized.execution_seed)
        self.assertEqual(sampler_node["inputs"]["steps"], 8)
        self.assertEqual(sampler_node["inputs"]["cfg"], 1.0)
        self.assertEqual(sampler_node["inputs"]["sampler_name"], "euler")
        self.assertEqual(sampler_node["inputs"]["scheduler"], "simple")
        self.assertEqual(sampler_node["inputs"]["denoise"], 1.0)
        self.assertEqual(sampler_node["inputs"]["negative"], [zero_node_id, 0])
        self.assertEqual(zero_node["inputs"]["conditioning"], sampler_node["inputs"]["positive"])

    def test_krea2_prompt_enhancement_default_and_explicit_false_survive_normalization(self) -> None:
        normalized_by_value: dict[object, object] = {}
        for raw_value in (None, False, "false"):
            payload = {
                "prompt": "KREA_PROMPT_SENTINEL",
                "profile": "krea2_turbo",
                "checkpoint_name": "",
                "vae_name": "",
                "text_encoder_name": "",
            }
            if raw_value is not None:
                payload["prompt_enhancement_enabled"] = raw_value
            with self.subTest(raw_value=raw_value), mock.patch(
                "rookieui.services.txt2img.discover_model_inventory",
                return_value=self._krea2_turbo_inventory(),
            ):
                normalized = normalize_txt2img_request(payload)
                normalized_by_value[raw_value] = normalized

        defaulted = normalized_by_value[None]
        self.assertTrue(defaulted.prompt_enhancement_enabled)
        self.assertIn("prompt_enhancement_enabled", defaulted.applied_defaults)
        for raw_value in (False, "false"):
            explicit = normalized_by_value[raw_value]
            self.assertFalse(explicit.prompt_enhancement_enabled)
            self.assertNotIn("prompt_enhancement_enabled", explicit.applied_defaults)
            self.assertFalse(explicit.to_payload()["prompt_enhancement_enabled"])

    def test_translate_krea2_enabled_emits_source_backed_prompt_enhancement_graph(self) -> None:
        class CompatibleTextGenerate:
            @classmethod
            def INPUT_TYPES(cls) -> dict[str, object]:
                return {
                    "required": {
                        "clip": ("CLIP",),
                        "prompt": ("STRING",),
                        "max_length": ("INT",),
                        "sampling_mode": ("COMFY_DYNAMICCOMBO_V3",),
                    },
                    "optional": {
                        "thinking": ("BOOLEAN",),
                        "use_default_template": ("BOOLEAN",),
                    },
                }

        fake_nodes = mock.Mock(NODE_CLASS_MAPPINGS={"TextGenerate": CompatibleTextGenerate})
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._krea2_turbo_inventory(),
        ), mock.patch.dict(sys.modules, {"nodes": fake_nodes}):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "KREA_PROMPT_SENTINEL",
                    "profile": "krea2_turbo",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "prompt_enhancement_enabled": True,
                    "seed": 123,
                }
            )
            result = translate_txt2img_request(normalized).to_payload()

        workflow = result["workflow"]
        by_type: dict[str, list[tuple[str, dict[str, object]]]] = {}
        for node_id, node in workflow.items():
            by_type.setdefault(node["class_type"], []).append((node_id, node))

        self.assertTrue(result["normalized_request"]["prompt_enhancement_enabled"])
        self.assertEqual(len(by_type["TextGenerate"]), 1)
        self.assertEqual(len(by_type["ComfySwitchNode"]), 1)
        self.assertEqual(len(by_type["PrimitiveBoolean"]), 1)
        text_generate_id, text_generate = by_type["TextGenerate"][0]
        switch_id, prompt_switch = by_type["ComfySwitchNode"][0]
        toggle_id, toggle = by_type["PrimitiveBoolean"][0]
        prompt_id, raw_prompt = next(
            (node_id, node)
            for node_id, node in by_type["PrimitiveStringMultiline"]
            if node["inputs"]["value"] == "KREA_PROMPT_SENTINEL"
        )
        template_id, template = next(iter(by_type["StringReplace"]))
        clip_loader_id, _ = next(iter(by_type["CLIPLoader"]))
        clip_encode = next(iter(by_type["CLIPTextEncode"]))[1]

        self.assertIn("expert prompt engineer", template["inputs"]["string"])
        self.assertIn("User's Input", template["inputs"]["string"])
        self.assertEqual(template["inputs"]["find"], "{prompt}")
        self.assertEqual(template["inputs"]["replace"], [prompt_id, 0])
        self.assertEqual(
            text_generate["inputs"],
            {
                "prompt": [template_id, 0],
                "max_length": 512,
                "sampling_mode": "on",
                "sampling_mode.temperature": 0.7,
                "sampling_mode.top_k": 64,
                "sampling_mode.top_p": 0.95,
                "sampling_mode.min_p": 0.05,
                "sampling_mode.repetition_penalty": 1.05,
                "sampling_mode.seed": 0,
                "sampling_mode.presence_penalty": 0,
                "thinking": False,
                "use_default_template": True,
                "clip": [clip_loader_id, 0],
            },
        )
        self.assertIs(toggle["inputs"]["value"], True)
        self.assertEqual(prompt_switch["inputs"]["switch"], [toggle_id, 0])
        self.assertEqual(prompt_switch["inputs"]["on_false"], [prompt_id, 0])
        self.assertEqual(prompt_switch["inputs"]["on_true"], [text_generate_id, 0])
        self.assertEqual(clip_encode["inputs"]["text"], [switch_id, 0])
        self.assertIs(
            result["generation_metadata"]["extra_pnginfo"]["rookieui"]["prompt_enhancement_enabled"],
            True,
        )

    def _translate_krea2_enhanced_with_host_nodes(self, mappings: dict[str, object]) -> dict[str, object]:
        fake_nodes = mock.Mock(NODE_CLASS_MAPPINGS=mappings)
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._krea2_turbo_inventory(),
        ), mock.patch.dict(sys.modules, {"nodes": fake_nodes}):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "KREA_PROMPT_SENTINEL",
                    "profile": "krea2_turbo",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "prompt_enhancement_enabled": True,
                    "seed": 123,
                }
            )
            return translate_txt2img_request(normalized).to_payload()

    def _translate_enhanced_workflow(self, profile: str, mappings: dict[str, object] | None) -> dict[str, object]:
        """Translate an enhancement-enabled request against a fake host, or against none."""
        if profile == "krea2_turbo":
            inventory = self._krea2_turbo_inventory()
            selectors = {"checkpoint_name": "", "vae_name": "", "text_encoder_name": ""}
        else:
            variant = "ernie-image-turbo" if profile == "ernie_image_turbo" else "ernie-image"
            inventory = ModelInventorySnapshot(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=[f"ernie\\{variant}.safetensors"],
                vae=["flux2-vae.safetensors"],
                text_encoders=["Ministral3_3B_fp16.safetensors", "ernie-image-prompt-enhancer.safetensors"],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux2-vae.safetensors",
                default_text_encoder="Ministral3_3B_fp16.safetensors",
                controlnet=[],
            )
            selectors = {
                "checkpoint_name": f"ernie/{variant}.safetensors",
                "vae_name": "flux2-vae.safetensors",
                "text_encoder_name": "Ministral3_3B_fp16.safetensors",
            }
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory", return_value=inventory
        ), _host_nodes(mappings):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "ENHANCER_PROMPT_SENTINEL",
                    "profile": profile,
                    "prompt_enhancement_enabled": True,
                    "seed": 123,
                    **selectors,
                }
            )
            return translate_txt2img_request(normalized).to_payload()["workflow"]

    @staticmethod
    def _enhancer_nodes(workflow: dict[str, object]) -> list[dict[str, object]]:
        return [node for node in workflow.values() if node["class_type"].startswith("TextGenerate")]

    def _assert_only_enhancer_class_differs(
        self, v1_workflow: dict[str, object], v2_workflow: dict[str, object]
    ) -> None:
        self.assertEqual(v1_workflow.keys(), v2_workflow.keys())
        changed = [node_id for node_id in v1_workflow if v1_workflow[node_id] != v2_workflow[node_id]]
        self.assertEqual(len(changed), 1)
        before, after = v1_workflow[changed[0]], v2_workflow[changed[0]]
        self.assertEqual(before["class_type"], "TextGenerate")
        self.assertEqual(after, {**before, "class_type": "TextGenerateV2"})

    def test_krea2_enhancement_emits_text_generate_v2_on_a_compatible_host(self) -> None:
        v1 = _host_node_class(_text_generate_schema(v2=False))
        v2 = _host_node_class(_text_generate_schema(v2=True))

        workflow = self._translate_enhanced_workflow("krea2_turbo", {"TextGenerate": v1, "TextGenerateV2": v2})

        enhancers = self._enhancer_nodes(workflow)
        self.assertEqual([node["class_type"] for node in enhancers], ["TextGenerateV2"])
        template_id = next(k for k, node in workflow.items() if node["class_type"] == "StringReplace")
        clip_loader_id = next(k for k, node in workflow.items() if node["class_type"] == "CLIPLoader")
        self.assertEqual(
            enhancers[0]["inputs"],
            {
                "prompt": [template_id, 0],
                "max_length": 512,
                "sampling_mode": "on",
                "sampling_mode.temperature": 0.7,
                "sampling_mode.top_k": 64,
                "sampling_mode.top_p": 0.95,
                "sampling_mode.min_p": 0.05,
                "sampling_mode.repetition_penalty": 1.05,
                "sampling_mode.seed": 0,
                "sampling_mode.presence_penalty": 0,
                "thinking": False,
                "use_default_template": True,
                "clip": [clip_loader_id, 0],
            },
        )
        self._assert_only_enhancer_class_differs(
            self._translate_enhanced_workflow("krea2_turbo", {"TextGenerate": v1}), workflow
        )

    def test_krea2_enhancement_works_on_a_host_with_only_text_generate_v2(self) -> None:
        v2 = _host_node_class(_text_generate_schema(v2=True))

        workflow = self._translate_enhanced_workflow("krea2_turbo", {"TextGenerateV2": v2})

        self.assertEqual([node["class_type"] for node in self._enhancer_nodes(workflow)], ["TextGenerateV2"])

    def test_ernie_enhancement_emits_text_generate_v2_on_a_compatible_host(self) -> None:
        v1 = _host_node_class(_text_generate_schema(v2=False))
        v2 = _host_node_class(_text_generate_schema(v2=True))
        for profile in ("ernie_image", "ernie_image_turbo"):
            with self.subTest(profile=profile):
                workflow = self._translate_enhanced_workflow(profile, {"TextGenerate": v1, "TextGenerateV2": v2})

                self.assertEqual(
                    [node["class_type"] for node in self._enhancer_nodes(workflow)], ["TextGenerateV2"]
                )
                self._assert_only_enhancer_class_differs(
                    self._translate_enhanced_workflow(profile, {"TextGenerate": v1}), workflow
                )

    def test_prompt_enhancement_keeps_text_generate_on_a_v1_only_host(self) -> None:
        v1 = _host_node_class(_text_generate_schema(v2=False))
        for profile in _ENHANCED_PROFILES:
            with self.subTest(profile=profile):
                workflow = self._translate_enhanced_workflow(profile, {"TextGenerate": v1})

                self.assertEqual([node["class_type"] for node in self._enhancer_nodes(workflow)], ["TextGenerate"])

    def test_prompt_enhancement_keeps_text_generate_when_v2_is_incompatible(self) -> None:
        v1 = _host_node_class(_text_generate_schema(v2=False))
        for reason, v2 in _incompatible_text_generate_v2_classes().items():
            for profile in _ENHANCED_PROFILES:
                with self.subTest(reason=reason, profile=profile):
                    workflow = self._translate_enhanced_workflow(
                        profile, {"TextGenerate": v1, "TextGenerateV2": v2}
                    )

                    self.assertEqual(
                        [node["class_type"] for node in self._enhancer_nodes(workflow)], ["TextGenerate"]
                    )

    def test_ernie_graph_is_unchanged_when_only_an_incomplete_text_generate_v2_exists(self) -> None:
        v1 = _host_node_class(_text_generate_schema(v2=False))
        incomplete_v2 = _incompatible_text_generate_v2_classes()["missing input"]
        for profile in ("ernie_image", "ernie_image_turbo"):
            with self.subTest(profile=profile):
                workflow = self._translate_enhanced_workflow(profile, {"TextGenerateV2": incomplete_v2})

                self.assertEqual(workflow, self._translate_enhanced_workflow(profile, {"TextGenerate": v1}))

    def test_prompt_enhancement_emits_text_generate_without_a_host_module(self) -> None:
        for profile in _ENHANCED_PROFILES:
            with self.subTest(profile=profile):
                workflow = self._translate_enhanced_workflow(profile, None)

                self.assertEqual([node["class_type"] for node in self._enhancer_nodes(workflow)], ["TextGenerate"])

    def test_translate_krea2_keeps_text_generate_when_v2_is_incomplete(self) -> None:
        class DeprecatedTextGenerate046:
            """Static mirror of Core 0.46 TextGenerate (a deprecated TextGenerateV2 subclass)."""

            @classmethod
            def INPUT_TYPES(cls) -> dict[str, object]:
                return {
                    "required": {
                        "clip": ("CLIP", {}),
                        "prompt": ("STRING", {"multiline": True, "dynamicPrompts": True, "default": ""}),
                        "max_length": ("INT", {"default": 512, "min": 1, "max": 32768}),
                        "sampling_mode": ("COMFY_DYNAMICCOMBO_V3", {}),
                    },
                    "optional": {
                        "image": ("IMAGE", {}),
                        "video": ("IMAGE", {}),
                        "audio": ("AUDIO", {}),
                        "thinking": ("BOOLEAN", {"default": False}),
                        "use_default_template": ("BOOLEAN", {"default": True}),
                        "mtp": ("COMBO", {"default": "auto"}),
                        "system_prompt": ("STRING", {"forceInput": True}),
                    },
                }

        class TextGenerateV2046:
            @classmethod
            def INPUT_TYPES(cls) -> dict[str, object]:
                return {"required": {"clip": ("CLIP", {}), "images": ("COMFY_AUTOGROW_V3", {})}}

        result = self._translate_krea2_enhanced_with_host_nodes(
            {"TextGenerate": DeprecatedTextGenerate046, "TextGenerateV2": TextGenerateV2046}
        )
        class_types = [node["class_type"] for node in result["workflow"].values()]
        self.assertEqual(class_types.count("TextGenerate"), 1)
        self.assertNotIn("TextGenerateV2", class_types)
        text_generate = next(node for node in result["workflow"].values() if node["class_type"] == "TextGenerate")
        self.assertEqual(text_generate["inputs"]["sampling_mode"], "on")
        self.assertEqual(text_generate["inputs"]["sampling_mode.presence_penalty"], 0)
        self.assertNotIn("mtp", text_generate["inputs"])

    def test_translate_krea2_fails_closed_when_only_an_incomplete_text_generate_v2_exists(self) -> None:
        # An incomplete V2 with no V1 is unusable: RookieUI refuses before host node replacement runs.
        class TextGenerateV2Only:
            @classmethod
            def INPUT_TYPES(cls) -> dict[str, object]:
                return {"required": {"clip": ("CLIP", {}), "prompt": ("STRING", {})}}

        with self.assertRaisesRegex(ValueError, "compatible host TextGenerate inputs"):
            self._translate_krea2_enhanced_with_host_nodes({"TextGenerateV2": TextGenerateV2Only})

    def test_translate_krea2_explicit_disabled_uses_only_raw_prompt_path(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._krea2_turbo_inventory(),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "KREA_PROMPT_SENTINEL",
                    "profile": "krea2_turbo",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "prompt_enhancement_enabled": False,
                }
            )
            result = translate_txt2img_request(normalized).to_payload()

        workflow = result["workflow"]
        class_types = [node["class_type"] for node in workflow.values()]
        clip_encode = next(node for node in workflow.values() if node["class_type"] == "CLIPTextEncode")
        effective_metadata = result["generation_metadata"]["extra_pnginfo"]["rookieui"][
            "prompt_enhancement_enabled"
        ]
        self.assertFalse(result["normalized_request"]["prompt_enhancement_enabled"])
        self.assertNotIn("TextGenerate", class_types)
        self.assertNotIn("ComfySwitchNode", class_types)
        self.assertEqual(clip_encode["inputs"]["text"], "KREA_PROMPT_SENTINEL")
        self.assertIs(effective_metadata, False)

    def test_krea2_enabled_fails_closed_for_missing_or_incompatible_host_text_generate(self) -> None:
        class IncompatibleTextGenerate:
            @classmethod
            def INPUT_TYPES(cls) -> dict[str, object]:
                return {
                    "required": {
                        "clip": ("CLIP",),
                        "prompt": ("STRING",),
                        "max_length": ("INT",),
                        "sampling_mode": ("DYNAMICCOMBO",),
                    },
                    "optional": {"use_default_template": ("BOOLEAN",)},
                }

        host_mappings = ({}, {"TextGenerate": IncompatibleTextGenerate})
        for mapping in host_mappings:
            fake_nodes = mock.Mock(NODE_CLASS_MAPPINGS=mapping)
            with self.subTest(mapping=tuple(mapping)), mock.patch(
                "rookieui.services.txt2img.discover_model_inventory",
                return_value=self._krea2_turbo_inventory(),
            ), mock.patch.dict(sys.modules, {"nodes": fake_nodes}):
                normalized = normalize_txt2img_request(
                    {
                        "prompt": "KREA_PROMPT_SENTINEL",
                        "profile": "krea2_turbo",
                        "checkpoint_name": "",
                        "vae_name": "",
                        "text_encoder_name": "",
                        "prompt_enhancement_enabled": True,
                    }
                )
                with self.assertRaisesRegex(
                    ValueError,
                    "Krea-2 prompt enhancement requires compatible host TextGenerate inputs",
                ) as raised:
                    translate_txt2img_request(normalized)
                error = str(raised.exception)
                self.assertNotIn("KREA_PROMPT_SENTINEL", error)
                self.assertNotRegex(error, r"[A-Za-z]:[\\/]")

    def test_translate_txt2img_request_applies_krea2_template_lora_when_resolved(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._krea2_turbo_inventory(include_lora=True),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "painted fashion editorial",
                    "profile": "krea 2",
                    "checkpoint_name": "",
                    "vae_name": "",
                    "text_encoder_name": "",
                    "template_lora_enabled": True,
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        lora_id, lora_node = next(
            (node_id, node) for node_id, node in workflow.items() if node["class_type"] == "LoraLoaderModelOnly"
        )
        sampler_node = next(node for node in workflow.values() if node["class_type"] == "KSampler")

        self.assertEqual(normalized.profile, "krea2_turbo")
        self.assertTrue(normalized.template_lora_enabled)
        self.assertEqual(normalized.template_lora_strength, 0.8)
        self.assertEqual(normalized.template_lora_trigger_word, "monochrome ink wash style")
        self.assertEqual(normalized.prompt, "painted fashion editorial, monochrome ink wash style")
        self.assertEqual(normalized.template_lora_name, "Krea\\krea2_darkbrush.safetensors")
        self.assertEqual(lora_node["inputs"]["lora_name"], "Krea\\krea2_darkbrush.safetensors")
        self.assertEqual(lora_node["inputs"]["strength_model"], 0.8)
        self.assertEqual(lora_node["inputs"]["model"], ["1", 0])
        self.assertEqual(sampler_node["inputs"]["model"], [lora_id, 0])

    def test_krea2_installed_lora_remains_inactive_when_flag_is_missing_or_false(self) -> None:
        for payload_override in ({}, {"template_lora_enabled": False, "template_lora_name": "Krea/krea2_darkbrush.safetensors"}):
            with self.subTest(payload_override=payload_override), mock.patch(
                "rookieui.services.txt2img.discover_model_inventory",
                return_value=self._krea2_turbo_inventory(include_lora=True),
            ):
                normalized = normalize_txt2img_request(
                    {
                        "prompt": "painted fashion editorial",
                        "profile": "krea2_turbo",
                        "checkpoint_name": "",
                        "vae_name": "",
                        "text_encoder_name": "",
                        **payload_override,
                    }
                )
                workflow = translate_txt2img_request(normalized).workflow
                self.assertFalse(normalized.template_lora_enabled)
                self.assertEqual(normalized.template_lora_name, "")
                self.assertEqual(normalized.prompt, "painted fashion editorial")
                self.assertFalse(any(node["class_type"] == "LoraLoaderModelOnly" for node in workflow.values()))

    def test_enabled_template_lora_requires_inventory_selector(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=self._krea2_turbo_inventory(include_lora=False),
        ):
            with self.assertRaisesRegex(ValueError, "enabled template LoRA is missing from the host loras inventory"):
                normalize_txt2img_request(
                    {
                        "prompt": "painted fashion editorial",
                        "profile": "krea2_turbo",
                        "checkpoint_name": "",
                        "vae_name": "",
                        "text_encoder_name": "",
                        "template_lora_enabled": True,
                    }
                )

    def _template_lora_warnings(self, profile_id: str, *, enabled: bool, installed: bool) -> list[str]:
        official = {
            "krea2_turbo": "krea2_darkbrush.safetensors",
            "qwen_image": "Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors",
        }[profile_id]
        inventory = ModelInventorySnapshot(
            source="host",
            diffusion_models=[
                "krea\\krea2_turbo_fp8_scaled.safetensors", "qwen\\qwen_image_2512_fp8_e4m3fn.safetensors",
            ],
            vae=["qwen_image_vae.safetensors"],
            text_encoders=["qwen3vl_4b_fp8_scaled.safetensors", "qwen_2.5_vl_7b_fp8_scaled.safetensors"],
            loras=[official] if installed else [],
        )
        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=inventory):
            normalized = normalize_txt2img_request(
                {"prompt": "a lake", "profile": profile_id, "template_lora_enabled": enabled}
            )
        return [warning for warning in normalized.prompt_warnings if "missing from host inventory" in warning]

    def test_a_template_lora_that_is_off_brings_no_missing_file_warning(self) -> None:
        for profile_id in ("krea2_turbo", "qwen_image"):
            for installed in (False, True):
                with self.subTest(profile_id=profile_id, installed=installed):
                    self.assertEqual(
                        self._template_lora_warnings(profile_id, enabled=False, installed=installed), []
                    )

    def test_a_template_lora_that_is_on_without_its_file_still_warns(self) -> None:
        self.assertEqual(len(self._template_lora_warnings("qwen_image", enabled=True, installed=False)), 1)

    def test_translate_txt2img_request_appends_inline_lora_after_template_owned_lora_for_flux(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-dev.safetensors"],
                vae=["flux_vae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors"],
                loras=[
                    "Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors",
                    "Flux\\CinematicBoost.safetensors",
                ],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux_vae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial <lora:Flux/CinematicBoost.safetensors:0.55>",
                    "template_lora_name": "Flux/Flux_2-Turbo-LoRA_comfyui.safetensors",
                    "profile": "flux",
                    "checkpoint_name": "flux/flux1-dev.safetensors",
                    "vae_name": "flux_vae.safetensors",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        lora_nodes = {
            node_id: node for node_id, node in workflow.items() if node["class_type"] == "LoraLoaderModelOnly"
        }

        self.assertEqual(len(lora_nodes), 2)
        template_node_id = next(
            node_id
            for node_id, node in lora_nodes.items()
            if node["inputs"]["lora_name"] == "Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors"
        )
        inline_node_id = next(
            node_id
            for node_id, node in lora_nodes.items()
            if node["inputs"]["lora_name"] == "Flux\\CinematicBoost.safetensors"
        )
        self.assertEqual(lora_nodes[template_node_id]["inputs"]["model"], ["1", 0])
        self.assertEqual(lora_nodes[inline_node_id]["inputs"]["model"], [template_node_id, 0])
        self.assertEqual(lora_nodes[inline_node_id]["inputs"]["strength_model"], 0.55)
        sampler_node = next(node for node in workflow.values() if node["class_type"] == "KSampler")
        self.assertEqual(sampler_node["inputs"]["model"], [inline_node_id, 0])

    def test_normalize_txt2img_request_warns_when_non_sd_inline_lora_clip_strength_drifts(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["flux\\flux1-dev.safetensors"],
                vae=["flux_vae.safetensors"],
                text_encoders=["clip_l.safetensors", "t5xxl_fp16.safetensors"],
                loras=[
                    "Flux\\Flux_2-Turbo-LoRA_comfyui.safetensors",
                    "Flux\\CinematicBoost.safetensors",
                ],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux_vae.safetensors",
                default_text_encoder="clip_l.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial <lora:Flux/CinematicBoost.safetensors:0.55:0.8>",
                    "profile": "flux",
                    "checkpoint_name": "flux/flux1-dev.safetensors",
                    "vae_name": "flux_vae.safetensors",
                }
            )

        self.assertIn("PROMPT_NON_SD_INLINE_LORA_CLIP_STRENGTH_IGNORED", normalized.prompt_warning_codes)
        self.assertTrue(
            any("model-only" in warning.lower() and "CinematicBoost".lower() in warning.lower() for warning in normalized.prompt_warnings)
        )

    def test_translate_txt2img_request_uses_official_prompt_enhancement_chain_for_ernie_image(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["ernie\\ernie-image.safetensors"],
                vae=["flux2-vae.safetensors"],
                text_encoders=["Ministral3_3B_fp16.safetensors", "ernie-image-prompt-enhancer.safetensors"],
                loras=[],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux2-vae.safetensors",
                default_text_encoder="Ministral3_3B_fp16.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial",
                    "profile": "ernie_image",
                    "checkpoint_name": "ernie/ernie-image.safetensors",
                    "text_encoder_name": "Ministral3_3B_fp16.safetensors",
                    "vae_name": "flux2-vae.safetensors",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}
        self.assertEqual(result["workflow_kind"], "txt2img-ernie_image")
        self.assertIn("UNETLoader", class_types)
        self.assertIn("CLIPLoader", class_types)
        self.assertIn("VAELoader", class_types)
        self.assertIn("CLIPTextEncode", class_types)
        self.assertIn("TextGenerate", class_types)
        self.assertIn("ComfySwitchNode", class_types)
        self.assertEqual(normalized.aux_text_encoder_name, "ernie-image-prompt-enhancer.safetensors")
        self.assertNotIn("CLIPTextEncodeSDXL", class_types)

    def test_translate_txt2img_request_appends_inline_lora_for_non_template_ernie_builder(self) -> None:
        with mock.patch(
            "rookieui.services.txt2img.discover_model_inventory",
            return_value=mock.Mock(
                source="host",
                checkpoints=["SDXL\\realvisxl.safetensors"],
                diffusion_models=["ernie\\ernie-image.safetensors"],
                vae=["flux2-vae.safetensors"],
                text_encoders=["Ministral3_3B_fp16.safetensors", "ernie-image-prompt-enhancer.safetensors"],
                loras=["Ernie\\PainterlyLift.safetensors"],
                default_checkpoint="SDXL\\realvisxl.safetensors",
                default_vae="flux2-vae.safetensors",
                default_text_encoder="Ministral3_3B_fp16.safetensors",
                controlnet=[],
            ),
        ):
            normalized = normalize_txt2img_request(
                {
                    "prompt": "fashion editorial <lora:Ernie/PainterlyLift.safetensors:0.4>",
                    "profile": "ernie_image",
                    "checkpoint_name": "ernie/ernie-image.safetensors",
                    "text_encoder_name": "Ministral3_3B_fp16.safetensors",
                    "vae_name": "flux2-vae.safetensors",
                }
            )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        lora_node_id, lora_node = next(
            (node_id, node)
            for node_id, node in workflow.items()
            if node["class_type"] == "LoraLoaderModelOnly"
        )
        self.assertEqual(lora_node["inputs"]["model"], ["1", 0])
        self.assertEqual(lora_node["inputs"]["lora_name"], "Ernie\\PainterlyLift.safetensors")
        self.assertEqual(lora_node["inputs"]["strength_model"], 0.4)
        sampler_node = next(node for node in workflow.values() if node["class_type"] == "KSampler")
        self.assertEqual(sampler_node["inputs"]["model"], [lora_node_id, 0])

    def test_normalize_txt2img_request_applies_hires_defaults(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "hires_enabled": True,
            }
        )

        self.assertTrue(request.hires_enabled)
        self.assertEqual(request.hires_scale, 1.5)
        self.assertEqual(request.hires_steps, 14)
        self.assertEqual(request.hires_upscale_method, "bislerp")

    def test_normalize_txt2img_request_accepts_hires_denoise_upper_bound(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "hires_enabled": True,
                "hires_denoise": 1.0,
            }
        )

        self.assertEqual(request.hires_denoise, 1.0)

    def test_normalize_txt2img_request_treats_hires_steps_zero_as_same_as_base_steps(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "steps": 24,
                "hires_enabled": True,
                "hires_steps": 0,
            }
        )

        self.assertEqual(request.hires_steps, 24)

    def test_normalize_txt2img_request_does_not_require_hires_values_when_disabled(self) -> None:
        request = normalize_txt2img_request(
            {
                "prompt": "city skyline",
                "hires_enabled": False,
                "hires_scale": "",
                "hires_steps": "",
                "hires_denoise": "",
                "hires_upscale_method": "",
            }
        )

        self.assertFalse(request.hires_enabled)
        self.assertEqual(request.hires_scale, 1.5)
        self.assertEqual(request.hires_steps, 14)
        self.assertEqual(request.hires_denoise, 0.35)
        self.assertEqual(request.hires_upscale_method, "bislerp")

    def test_normalize_txt2img_request_still_validates_hires_values_when_enabled(self) -> None:
        with self.assertRaisesRegex(ValueError, "hires_scale must be between"):
            normalize_txt2img_request(
                {
                    "prompt": "city skyline",
                    "hires_enabled": True,
                    "hires_scale": 0.5,
                }
            )

    def test_translate_txt2img_request_builds_sd15_workflow_with_clip_skip_node(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "neon alley",
                "clip_skip": 2,
                "sampler_name": "Euler a",
            }
        )

        result = translate_txt2img_request(normalized).to_payload()

        self.assertEqual(result["workflow_kind"], "txt2img-sd15")
        self.assertEqual(result["workflow"]["2"]["class_type"], "CLIPSetLastLayer")
        self.assertEqual(result["workflow"]["6"]["inputs"]["sampler_name"], "euler_ancestral")
        self.assertEqual(result["workflow"]["6"]["inputs"]["seed"], result["normalized_request"]["execution_seed"])

    def _assert_clip_skip_chain(self, payload: dict[str, object], *loras: str) -> None:
        normalized = normalize_txt2img_request({"prompt": "neon alley", "clip_skip": 2, **payload})

        workflow = translate_txt2img_request(normalized).to_payload()["workflow"]

        chain = [
            "CLIPSetLastLayer[0] -2",
            *(f"LoraLoader[1] {name}" for name in loras),
            f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}",
        ]
        self.assertEqual(clip_chains(workflow), [chain, chain])

    def test_translate_txt2img_request_keeps_the_selected_lora_under_clip_skip(self) -> None:
        self._assert_clip_skip_chain(
            {"lora_name": "detail_tweaker.safetensors"},
            "detail_tweaker.safetensors",
        )

    def test_translate_txt2img_request_keeps_an_inline_lora_under_clip_skip(self) -> None:
        self._assert_clip_skip_chain(
            {"prompt": "neon alley <lora:detail_tweaker.safetensors:0.8>"},
            "detail_tweaker.safetensors",
        )

    def test_translate_txt2img_request_keeps_every_lora_in_order_under_clip_skip(self) -> None:
        # Nearest first: the second tag loads on top of the first.
        self._assert_clip_skip_chain(
            {"prompt": "neon alley <lora:detail_tweaker.safetensors:0.8> <lora:cinematic_helper.safetensors:0.5>"},
            "cinematic_helper.safetensors",
            "detail_tweaker.safetensors",
        )

    def test_translate_txt2img_request_applies_clip_skip_to_the_checkpoint_without_a_lora(self) -> None:
        self._assert_clip_skip_chain({})

    def _translate_with_adetailer(self, *units: dict[str, object], **payload: object):
        normalized = normalize_txt2img_request(
            {
                "prompt": "master portrait",
                "seed": 5,
                "adetailer": {
                    "enabled": True,
                    "units": [{"enabled": True, "detector": "face_yolov8n.pt", **unit} for unit in units],
                },
                **payload,
            }
        )
        return normalized, translate_txt2img_request(normalized).to_payload()["workflow"]

    def _assert_layers(self, workflow: dict, chains: list[list[str]], layer_nodes: int) -> None:
        # The page's two encoders come first, then two for each ADetailer unit.
        self.assertEqual(clip_chains(workflow), [chain for chain in chains for _ in range(2)])
        self.assertEqual(sum(node["class_type"] == "CLIPSetLastLayer" for node in workflow.values()), layer_nodes)

    def test_translate_txt2img_adetailer_unit_takes_the_page_clip_skip(self) -> None:
        normalized, workflow = self._translate_with_adetailer({}, clip_skip=2, lora_name="detail_tweaker.safetensors")

        chain = [
            "CLIPSetLastLayer[0] -2",
            "LoraLoader[1] detail_tweaker.safetensors",
            f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}",
        ]
        self._assert_layers(workflow, [chain, chain], 2)

    def test_translate_txt2img_adetailer_unit_uses_its_own_clip_skip(self) -> None:
        normalized, workflow = self._translate_with_adetailer({"use_clip_skip": True, "clip_skip": 3}, clip_skip=2)

        checkpoint = f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}"
        self._assert_layers(
            workflow,
            [["CLIPSetLastLayer[0] -2", checkpoint], ["CLIPSetLastLayer[0] -3", checkpoint]],
            2,
        )

    def test_translate_txt2img_adetailer_unit_clip_skip_works_without_a_page_clip_skip(self) -> None:
        normalized, workflow = self._translate_with_adetailer({"use_clip_skip": True, "clip_skip": 2})

        checkpoint = f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}"
        self._assert_layers(workflow, [[checkpoint], ["CLIPSetLastLayer[0] -2", checkpoint]], 1)

    def test_translate_txt2img_adetailer_units_keep_their_own_clip_skip(self) -> None:
        normalized, workflow = self._translate_with_adetailer(
            {},
            {"detector": "hand_yolov8n.pt", "use_clip_skip": True, "clip_skip": 3},
            clip_skip=2,
        )

        checkpoint = f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}"
        page = ["CLIPSetLastLayer[0] -2", checkpoint]
        self._assert_layers(workflow, [page, page, ["CLIPSetLastLayer[0] -3", checkpoint]], 3)

    def test_translate_txt2img_adetailer_applies_clip_skip_to_its_own_checkpoint(self) -> None:
        normalized, workflow = self._translate_with_adetailer(
            {"use_checkpoint": True, "checkpoint_name": "detailer.safetensors"},
            clip_skip=2,
        )

        self._assert_layers(
            workflow,
            [
                ["CLIPSetLastLayer[0] -2", f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}"],
                ["CLIPSetLastLayer[0] -2", "CheckpointLoaderSimple[1] detailer.safetensors"],
            ],
            2,
        )

    def test_translate_txt2img_adetailer_clip_skip_of_one_overrides_the_page(self) -> None:
        normalized, workflow = self._translate_with_adetailer({"use_clip_skip": True, "clip_skip": 1}, clip_skip=2)

        checkpoint = f"CheckpointLoaderSimple[1] {normalized.checkpoint_name}"
        self._assert_layers(workflow, [["CLIPSetLastLayer[0] -2", checkpoint], [checkpoint]], 1)

    def test_translate_txt2img_adetailer_clip_skip_is_ignored_without_profile_support(self) -> None:
        for profile in ("sdxl", "pony", "illustrious", "noob", "z_image_turbo"):
            with self.subTest(profile=profile), contextlib.ExitStack() as patches:
                if profile == "z_image_turbo":
                    patches.enter_context(
                        mock.patch(
                            "rookieui.services.txt2img.discover_model_inventory",
                            return_value=self._z_image_turbo_inventory(),
                        )
                    )
                _, plain = self._translate_with_adetailer({}, profile=profile)
                _, skipped = self._translate_with_adetailer({"use_clip_skip": True, "clip_skip": 2}, profile=profile)

                self.assertEqual(skipped, plain)
                self.assertNotIn("CLIPSetLastLayer", [node["class_type"] for node in skipped.values()])

    def _translate_unit_loras(
        self,
        *units: dict[str, object],
        inventory: ModelInventorySnapshot | None = None,
        **payload: object,
    ) -> dict:
        with _unit_lora_host(inventory or _unit_lora_inventory()):
            _, workflow = self._translate_with_adetailer(*units, **payload)
        return workflow

    def _sd_model(self, *loras: str, checkpoint: str = _BASE_CKPT) -> list[str]:
        return [*(f"LoraLoader {entry}" for entry in loras), f"CheckpointLoaderSimple {checkpoint}"]

    def _sd_clip(self, *files: str, checkpoint: str = _BASE_CKPT) -> list[str]:
        return [*(f"LoraLoader[1] {name}" for name in files), f"CheckpointLoaderSimple[1] {checkpoint}"]

    def test_adetailer_unit_loads_the_lora_of_its_own_prompt(self) -> None:
        workflow = self._translate_unit_loras(
            {"prompt": "detailed face <lora:unit_b:0.7>"}, prompt="master portrait <lora:page_a:0.8>"
        )

        page = self._sd_model(f"{_PAGE_LORA} 0.8")
        unit = self._sd_model(f"{_UNIT_LORA} 0.7", f"{_PAGE_LORA} 0.8")
        self.assertEqual(model_chains(workflow), [page, unit])
        page_clip = self._sd_clip(_PAGE_LORA)
        unit_clip = self._sd_clip(_UNIT_LORA, _PAGE_LORA)
        self.assertEqual(clip_chains(workflow), [page_clip, page_clip, unit_clip, unit_clip])

    def test_adetailer_unit_strength_replaces_the_page_strength_of_the_same_file(self) -> None:
        workflow = self._translate_unit_loras(
            {"prompt": "face <lora:page_a:0.3>"}, prompt="master portrait <lora:page_a:0.8>"
        )

        self.assertEqual(
            model_chains(workflow),
            [self._sd_model(f"{_PAGE_LORA} 0.8"), self._sd_model(f"{_PAGE_LORA} 0.3")],
        )

    def test_adetailer_unit_without_a_tag_keeps_the_page_sources(self) -> None:
        workflow = self._translate_unit_loras(
            {"prompt": "face <lora:unit_b:0.7>"},
            {"detector": "hand_yolov8n.pt", "prompt": "hands"},
            prompt="master portrait <lora:page_a:0.8>",
        )

        page = self._sd_model(f"{_PAGE_LORA} 0.8")
        unit = self._sd_model(f"{_UNIT_LORA} 0.7", f"{_PAGE_LORA} 0.8")
        self.assertEqual(model_chains(workflow), [page, unit, page])
        samplers = [node["inputs"]["model"] for node in workflow.values() if "latent_image" in node["inputs"]]
        self.assertEqual(samplers[0], samplers[2])

    def test_adetailer_unit_on_its_own_checkpoint_loads_only_its_own_lora(self) -> None:
        workflow = self._translate_unit_loras(
            {"prompt": "face <lora:unit_b:0.7>", "use_checkpoint": True, "checkpoint_name": _DETAIL_CKPT},
            prompt="master portrait <lora:page_a:0.8>",
        )

        self.assertEqual(
            model_chains(workflow),
            [
                self._sd_model(f"{_PAGE_LORA} 0.8"),
                self._sd_model(f"{_UNIT_LORA} 0.7", checkpoint=_DETAIL_CKPT),
            ],
        )
        self.assertEqual(clip_chains(workflow)[2:], [self._sd_clip(_UNIT_LORA, checkpoint=_DETAIL_CKPT)] * 2)

    def test_adetailer_unit_lora_stays_below_the_clip_skip_layer(self) -> None:
        workflow = self._translate_unit_loras(
            {"prompt": "face <lora:unit_b:0.7>"}, prompt="master portrait <lora:page_a:0.8>", clip_skip=2
        )

        layer = "CLIPSetLastLayer[0] -2"
        self.assertEqual(clip_chains(workflow)[2:], [[layer, *self._sd_clip(_UNIT_LORA, _PAGE_LORA)]] * 2)

    def test_adetailer_unit_loads_the_lora_of_its_negative_prompt(self) -> None:
        workflow = self._translate_unit_loras({"negative_prompt": "blurry <lora:unit_b:0.5>"})

        self.assertEqual(model_chains(workflow), [self._sd_model(), self._sd_model(f"{_UNIT_LORA} 0.5")])

    def test_adetailer_unit_lora_takes_the_profile_sampling_shift(self) -> None:
        inventory = _unit_lora_inventory(
            diffusion_models=["zimage\\z_image_bf16.safetensors"],
            vae=["ae.safetensors"],
            text_encoders=["qwen_3_4b.safetensors"],
            default_vae="ae.safetensors",
            default_text_encoder="qwen_3_4b.safetensors",
        )

        workflow = self._translate_unit_loras(
            {"prompt": "face <lora:unit_b:0.7>"},
            inventory=inventory,
            profile="z_image",
            prompt="master portrait <lora:page_a:0.8>",
        )

        shift = "ModelSamplingAuraFlow"
        loader = "UNETLoader zimage\\z_image_bf16.safetensors"
        self.assertEqual(
            model_chains(workflow),
            [
                [shift, f"LoraLoader {_PAGE_LORA} 0.8", loader],
                [shift, f"LoraLoader {_UNIT_LORA} 0.7", f"LoraLoader {_PAGE_LORA} 0.8", loader],
            ],
        )

    def test_adetailer_unit_lora_on_z_image_turbo(self) -> None:
        patch = "Z-Image\\Z-Image-Turbo-Fun-Controlnet-Union.safetensors"
        inventory = _unit_lora_inventory(
            diffusion_models=["zimage\\z_image_turbo_bf16.safetensors"],
            vae=["ae.safetensors"],
            text_encoders=["qwen_3_4b.safetensors"],
            model_patches=[patch],
            default_vae="ae.safetensors",
            default_text_encoder="qwen_3_4b.safetensors",
        )
        shift = "ModelSamplingAuraFlow"
        loader = "UNETLoader zimage\\z_image_turbo_bf16.safetensors"
        model_only = [f"LoraLoaderModelOnly {_UNIT_LORA} 0.7", f"LoraLoaderModelOnly {_PAGE_LORA} 0.8", loader]
        with_clip = [f"LoraLoader {_UNIT_LORA} 0.7", f"LoraLoader {_PAGE_LORA} 0.8", loader]
        control = {"enabled": True, "module": "canny", "model": patch, "image_asset": "source-image"}
        controlled = {"controlnet_units": [control]}
        # Beside a ControlNet unit Turbo keeps its own template and loads LoRAs on the model only; without one the
        # graph is the SDXL-style one.
        for name, page, unit, expected in (
            ("without ControlNet", {}, {}, [shift, *with_clip]),
            ("beside ControlNet", controlled, {}, [shift, *model_only]),
            (
                "repeating the ControlNet unit",
                controlled,
                {"controlnet": {"mode": "passthrough"}},
                [shift, "QwenImageDiffsynthControlnet", *model_only],
            ),
        ):
            with self.subTest(name):
                workflow = self._translate_unit_loras(
                    {"prompt": "face <lora:unit_b:0.7>", **unit},
                    inventory=inventory,
                    profile="z_image_turbo",
                    prompt="master portrait <lora:page_a:0.8>",
                    **page,
                )

                self.assertEqual(model_chains(workflow)[-1], expected)
                if page:
                    self.assertNotIn("LoraLoader", [node["class_type"] for node in workflow.values()])

    def test_adetailer_unit_lora_name_is_refused_like_a_page_lora_name(self) -> None:
        for name, message in (
            ("missing", _UNKNOWN_LORA),
            ("twin", "inline_lora_name 'twin' fits several LoRA files"),
        ):
            for field in ("prompt", "negative_prompt"):
                with self.subTest(name=name, field=field):
                    with self.assertRaisesRegex(ValueError, message):
                        self._translate_unit_loras({field: f"face <lora:{name}:1>"})

    def test_adetailer_unit_that_does_not_run_may_name_any_lora(self) -> None:
        wrong = {"prompt": "face <lora:missing:1>"}
        for name, unit, block in (
            ("unit switched off", {**wrong, "enabled": False}, True),
            ("no detector", {**wrong, "detector": "None"}, True),
            ("block switched off", wrong, False),
        ):
            with self.subTest(name), _unit_lora_host(_unit_lora_inventory()):
                normalized = normalize_txt2img_request(
                    {
                        "prompt": "master portrait",
                        "adetailer": {
                            "enabled": block,
                            "units": [{"enabled": True, "detector": "face_yolov8n.pt", **unit}],
                        },
                    }
                )

                self.assertEqual(translate_txt2img_request(normalized).to_payload()["workflow_kind"], "txt2img-sd15")

    def test_adetailer_controls_without_effect_are_warned_about_once(self) -> None:
        def normalize(*units: dict[str, object]):
            return normalize_txt2img_request(
                {
                    "prompt": "master portrait",
                    "adetailer": {
                        "enabled": True,
                        "units": [{"enabled": True, "detector": "face_yolov8n.pt", **unit} for unit in units],
                    },
                }
            ).adetailer

        plain = normalize({}, {})
        block = normalize({"use_noise_multiplier": True}, {"restore_face": True})

        self.assertEqual(block.warning_codes.count(_OPTION_CODE), 1)
        self.assertIn(
            "ADetailer noise multiplier and face restoration are not supported; the setting was ignored.",
            block.warnings,
        )
        self.assertEqual(block.diagnostics["degraded"], plain.diagnostics["degraded"])
        self.assertNotIn(_OPTION_CODE, normalize({}, {"enabled": False, "restore_face": True}).warning_codes)

    def test_every_profile_with_adetailer_loads_a_page_lora(self) -> None:
        # A new profile with ADetailer but without LoRA loading would drop a unit's tag without a word.
        for profile, features in SUPPORT.items():
            if "adetailer" not in features:
                continue
            with self.subTest(profile=profile):
                inventory = _profile_inventory(profile)
                with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=inventory):
                    normalized = normalize_txt2img_request(
                        {
                            "profile": profile,
                            "prompt": "master portrait <lora:synthetic_detail.safetensors:1>",
                        }
                    )
                workflow = translate_txt2img_request(normalized).to_payload()["workflow"]

                self.assertRegex(str(model_chains(workflow)[0]), "LoraLoader(ModelOnly)? synthetic_detail")

    def test_translate_txt2img_request_builds_sdxl_workflow(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "fashion editorial",
                "profile": "pony",
            }
        )

        result = translate_txt2img_request(normalized).to_payload()

        self.assertEqual(result["workflow_kind"], "txt2img-sdxl")
        self.assertEqual(result["workflow"]["2"]["class_type"], "RookieUIA1111CLIPTextEncodeSDXL")
        self.assertEqual(result["workflow"]["5"]["inputs"]["scheduler"], "karras")

    def test_translate_txt2img_request_builds_hires_workflow(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "fashion editorial",
                "profile": "sd15",
                "hires_enabled": True,
                "hires_steps": 12,
                "hires_scale": 1.8,
                "hires_denoise": 0.4,
            }
        )

        result = translate_txt2img_request(normalized).to_payload()

        self.assertEqual(result["workflow_kind"], "txt2img-sd15-hires")
        class_types = {node["class_type"] for node in result["workflow"].values()}
        self.assertIn("LatentUpscaleBy", class_types)
        sampler_nodes = [
            node for node in result["workflow"].values() if node["class_type"] == "KSampler"
        ]
        self.assertEqual(len(sampler_nodes), 2)

    def test_translate_txt2img_request_appends_adetailer_refinement_after_base_decode(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "master portrait",
                "negative_prompt": "blur",
                "profile": "sd15",
                "steps": 22,
                "cfg_scale": 6.5,
                "sampler_name": "Euler a",
                "scheduler_name": "normal",
                "adetailer": {
                    "enabled": True,
                    "units": [
                        {
                            "enabled": True,
                            "detector": "face_yolov8n.pt",
                            "prompt": "[SKIP] [SEP] face [PROMPT]",
                            "negative_prompt": "",
                            "confidence": 0.42,
                            "mask_k": 2,
                            "mask_min_ratio": 0.01,
                            "mask_max_ratio": 0.8,
                            "x_offset": 4,
                            "y_offset": -3,
                            "dilate_erode": 6,
                            "mask_blur": 5,
                            "use_steps": True,
                            "steps": 9,
                            "use_cfg_scale": True,
                            "cfg_scale": 8.5,
                            "use_sampler": True,
                            "sampler_name": "DPM++ 2M Karras",
                        }
                    ],
                },
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        workflow = result["workflow"]
        mask_nodes = [node for node in workflow.values() if node["class_type"] == "RookieUIADetailerDetectMask"]
        sampler_nodes = [node for node in workflow.values() if node["class_type"] == "KSampler"]
        decode_nodes = [(node_id, node) for node_id, node in workflow.items() if node["class_type"] == "VAEDecode"]
        save_nodes = [node for node in workflow.values() if node["class_type"] == "RookieUISaveImageWithMetadata"]
        encode_texts = [
            node["inputs"]["text"]
            for node in workflow.values()
            if node["class_type"] == "RookieUIA1111CLIPTextEncode" and "text" in node["inputs"]
        ]

        self.assertEqual(len(mask_nodes), 1)
        self.assertEqual(mask_nodes[0]["inputs"]["detector"], "face_yolov8n.pt")
        self.assertEqual(mask_nodes[0]["inputs"]["confidence"], 0.42)
        self.assertEqual(mask_nodes[0]["inputs"]["x_offset"], 4)
        self.assertEqual(len(sampler_nodes), 2)
        detailer_sampler = sampler_nodes[-1]
        self.assertEqual(detailer_sampler["inputs"]["steps"], 9)
        self.assertEqual(detailer_sampler["inputs"]["cfg"], 8.5)
        self.assertEqual(detailer_sampler["inputs"]["sampler_name"], "dpmpp_2m")
        self.assertEqual(detailer_sampler["inputs"]["scheduler"], "karras")
        self.assertIn("face master portrait", encode_texts)
        self.assertIn("blur", encode_texts)
        self.assertEqual(save_nodes[0]["inputs"]["images"], [decode_nodes[-1][0], 0])

    def test_translate_txt2img_request_uses_rookieui_a1111_encode_for_sd15_attention_prompt(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "portrait [soft light]",
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}

        self.assertIn("RookieUIA1111CLIPTextEncode", class_types)

    def test_translate_txt2img_request_ignores_adetailer_none_detector_units(self) -> None:
        normalized = normalize_txt2img_request(
            {
                "prompt": "master portrait",
                "adetailer": {
                    "enabled": True,
                    "units": [{"enabled": True, "detector": "None"}],
                },
            }
        )

        result = translate_txt2img_request(normalized).to_payload()
        class_types = {node["class_type"] for node in result["workflow"].values()}

        self.assertNotIn("RookieUIADetailerDetectMask", class_types)
        self.assertEqual(
            len([node for node in result["workflow"].values() if node["class_type"] == "KSampler"]),
            1,
        )

    def test_txt2img_route_returns_translation_payload(self) -> None:
        response = asyncio.run(
            routes.txt2img(
                _FakeJsonRequest(
                    {
                        "prompt": "forest shrine",
                        "profile": "sd15",
                        "scheduler_name": "normal",
                        "dry_run": True,
                    }
                )
            )
        )

        self.assertEqual(response["status"], 200)
        self.assertEqual(response["payload"]["workflow_kind"], "txt2img-sd15")
        self.assertIn("normalized_request", response["payload"])
        self.assertEqual(response["payload"]["normalized_request"]["dtype_profile"], "automatic")
        self.assertEqual(response["payload"]["submission"]["mode"], "dry-run")

    def test_txt2img_route_accepts_full_frontend_submit_payload(self) -> None:
        response = asyncio.run(
            routes.txt2img(
                _FakeJsonRequest(
                    {
                        "prompt": "forest shrine",
                        "negative_prompt": "low quality",
                        "profile": "sd15",
                        "dtype_profile": "Automatic",
                        "checkpoint_name": "__host_default__",
                        "vae_name": "Automatic",
                        "text_encoder_name": "Automatic",
                        "template_lora_name": "",
                        "lora_name": "",
                        "lora_strength_model": 1.0,
                        "lora_strength_clip": 1.0,
                        "width": 512,
                        "height": 512,
                        "steps": 20,
                        "cfg_scale": 7.0,
                        "shift": None,
                        "flux_guidance": None,
                        "edit_megapixels": None,
                        "sampler_name": "Euler a",
                        "scheduler_name": "normal",
                        "prompt_enhancement_enabled": None,
                        "seed": -1,
                        "seed_extra": False,
                        "batch_size": 1,
                        "batch_count": 1,
                        "clip_skip": 1,
                        "hires_enabled": False,
                        "hires_scale": 1.5,
                        "hires_steps": None,
                        "hires_denoise": 0.35,
                        "hires_upscale_method": "bislerp",
                        "adetailer": {"enabled": False, "units": []},
                        "controlnet_units": [],
                        "alwayson_scripts": {},
                        "dry_run": True,
                    }
                )
            )
        )

        self.assertEqual(response["status"], 200)
        normalized = response["payload"]["normalized_request"]
        self.assertEqual(normalized["profile"], "sd15")
        self.assertIsNone(normalized["edit_megapixels"])

    def test_txt2img_route_keeps_legacy_truthy_dry_run_string_behavior(self) -> None:
        response = asyncio.run(
            routes.txt2img(
                _FakeJsonRequest(
                    {
                        "prompt": "forest shrine",
                        "dry_run": "force-dry-run",
                    }
                )
            )
        )

        self.assertEqual(response["status"], 200)
        self.assertEqual(response["payload"]["submission"]["mode"], "dry-run")

    def test_txt2img_route_rejects_missing_prompt(self) -> None:
        response = asyncio.run(routes.txt2img(_FakeJsonRequest({"prompt": "   "})))

        self.assertEqual(response["status"], 400)
        self.assertEqual(response["payload"]["status"], "invalid-request")

    def test_txt2img_route_rejects_invalid_client_id(self) -> None:
        response = asyncio.run(
            routes.txt2img(
                _FakeJsonRequest(
                    {
                        "prompt": "forest shrine",
                        "dry_run": True,
                        "client_id": "browser 1",
                    }
                )
            )
        )

        self.assertEqual(response["status"], 400)
        self.assertEqual(response["payload"]["status"], "invalid-request")

    def test_txt2img_route_reports_host_unavailable_when_submission_requested(self) -> None:
        response = asyncio.run(routes.txt2img(_FakeJsonRequest({"prompt": "forest shrine"})))

        self.assertEqual(response["status"], 503)
        self.assertEqual(response["payload"]["status"], "host-unavailable")

    def test_txt2img_route_returns_queued_submission_payload(self) -> None:
        submit_mock = mock.AsyncMock(
            return_value={
                "accepted": True,
                "prompt_id": "prompt-123",
                "number": 3,
                "node_errors": {},
            }
        )
        with (
            mock.patch.object(
                routes,
                "_get_prompt_server_for_submission",
                return_value=object(),
            ),
            mock.patch.object(
                routes,
                "submit_prompt_workflow",
                new=submit_mock,
            ),
        ):
            response = asyncio.run(
                routes.txt2img(
                    _FakeJsonRequest(
                        {
                            "prompt": "forest shrine",
                            "profile": "sd15",
                            "client_id": "browser-1",
                        }
                    )
                )
            )

        self.assertEqual(response["status"], 200)
        self.assertEqual(response["payload"]["mode"], "queued")
        self.assertEqual(response["payload"]["submission"]["prompt_id"], "prompt-123")
        submit_kwargs = submit_mock.await_args.kwargs
        self.assertIn("extra_pnginfo", submit_kwargs)
        self.assertEqual(
            submit_kwargs["extra_pnginfo"]["rookieui"]["schema"],
            "rookieui.generation_metadata.v1",
        )
        self.assertEqual(submit_kwargs["extra_pnginfo"]["rookieui"]["surface"], "txt2img")
        self.assertNotIn("parameters", submit_kwargs["extra_pnginfo"])

    def test_txt2img_route_supports_hires_dry_run_payload(self) -> None:
        response = asyncio.run(
            routes.txt2img(
                _FakeJsonRequest(
                    {
                        "prompt": "forest shrine",
                        "dry_run": True,
                        "hires_enabled": True,
                        "hires_steps": 12,
                    }
                )
            )
        )

        self.assertEqual(response["status"], 200)
        self.assertEqual(response["payload"]["workflow_kind"], "txt2img-sd15-hires")
