from __future__ import annotations

import sys
import unittest
from unittest import mock

from rookieui.contracts.family_template_manifest import list_family_template_manifest_entries
from rookieui.contracts.models import ModelInventorySnapshot
from rookieui.services.model_inventory import (
    _build_inventory_snapshot,
    resolve_aux_text_encoder_selector_context,
    resolve_primary_model_selector_context,
    resolve_template_lora_selector_context,
    resolve_text_encoder_selector_context,
    resolve_vae_selector_context,
)
from rookieui.services.pnginfo import _infer_profile
from rookieui.services.txt2img import normalize_txt2img_request
from rookieui.services.workflow_translation import translate_txt2img_request

MODEL = "MiniMax\\minimax_h3_image_pruned_int8_convrot.safetensors"
ENCODER = "qwen3vl_32b_minimax_h3_int8_convrot.safetensors"
VAE = "minimax_h3_image_vae_fp16.safetensors"
VIDEO_MODEL = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
VIDEO_VAE = "minimax_h3_video_vae_fp16.safetensors"
LORA = "h3_style.safetensors"
# Every field the page's Generate sends for this model, with the values its controls hold.
PAGE_REQUEST = {
    "prompt": "A small fishing harbour at dawn, calm water, wooden boats, soft mist, natural light.",
    "negative_prompt": "",
    "profile": "minimax_h3_image",
    "dtype_profile": "automatic",
    "checkpoint_name": "minimax_h3_image_pruned_int8_convrot.safetensors",
    "vae_name": "minimax_h3_image_vae_fp16.safetensors",
    "text_encoder_name": "qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
    "width": 2048,
    "height": 2048,
    "steps": 6,
    "cfg_scale": 1,
    "shift": None,
    "flux_guidance": None,
    "edit_megapixels": None,
    "sampler_name": "euler",
    "scheduler_name": "simple",
    "ideogram_mode": "default",
    "prompt_enhancement_enabled": False,
    "seed": -1,
    "seed_extra": False,
    "batch_size": 1,
    "batch_count": 1,
    "clip_skip": 1,
    "hires_enabled": False,
    "hires_scale": 1.5,
    "hires_steps": 14,
    "hires_denoise": 0.35,
    "hires_upscale_method": "bislerp",
    "template_lora_name": "",
    "template_lora_enabled": False,
    "template_lora_strength": 1,
    "template_lora_trigger_word": "",
    "lora_name": "",
    "lora_strength_model": 1,
    "lora_strength_clip": 1,
    "adetailer": {},
    "controlnet_units": [],
}


def _inventory(**values: object) -> ModelInventorySnapshot:
    return ModelInventorySnapshot(**{
        "source": "host",
        "checkpoints": ["xl\\base.safetensors"],
        "diffusion_models": [VIDEO_MODEL, MODEL, "my_h3_finetune.safetensors"],
        "text_encoders": [ENCODER],
        "vae": [VIDEO_VAE, VAE],
        "loras": [LORA],
        **values,
    })


def _request(inventory: ModelInventorySnapshot | None = None, **payload: object):
    with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=inventory or _inventory()):
        return normalize_txt2img_request({"profile": "minimax_h3_image", "prompt": "harbour", "seed": 1, **payload})


def _graph(request) -> dict:
    return translate_txt2img_request(request).workflow


def _only(workflow: dict, class_type: str) -> tuple[str, dict]:
    [found] = [(node_id, node["inputs"]) for node_id, node in workflow.items() if node["class_type"] == class_type]
    return found


class MiniMaxH3ImageGraphTests(unittest.TestCase):
    def test_graph_of_the_official_template_with_the_enhancer_off(self) -> None:
        prompt = "(cat:1.3) <Picture 1> BREAK dog"
        workflow = _graph(_request(prompt=prompt, negative_prompt="blur"))

        self.assertEqual(
            sorted(node["class_type"] for node in workflow.values()),
            sorted(["UNETLoader", "CLIPLoader", "VAELoader", "MiniMaxH3ImageConditioning", "ConditioningZeroOut",
                    "KSampler", "VAEDecode", "RookieUISaveImageWithMetadata"]),
        )
        unet_id, unet = _only(workflow, "UNETLoader")
        clip_id, clip = _only(workflow, "CLIPLoader")
        vae_id, vae = _only(workflow, "VAELoader")
        self.assertEqual((unet["unet_name"], clip["clip_name"], clip["type"], vae["vae_name"]),
                         (MODEL, ENCODER, "minimax", VAE))
        conditioning_id, conditioning = _only(workflow, "MiniMaxH3ImageConditioning")
        self.assertEqual(conditioning, {
            "clip": [clip_id, 0], "vae": [vae_id, 0], "prompt": prompt, "width": 2048, "height": 2048,
        })
        zero_id, zero = _only(workflow, "ConditioningZeroOut")
        self.assertEqual(zero["conditioning"], [conditioning_id, 0])
        _, sampler = _only(workflow, "KSampler")
        self.assertEqual(
            (sampler["model"], sampler["positive"], sampler["negative"], sampler["latent_image"]),
            ([unet_id, 0], [conditioning_id, 0], [zero_id, 0], [conditioning_id, 1]),
        )
        self.assertEqual(
            (sampler["steps"], sampler["cfg"], sampler["sampler_name"], sampler["scheduler"], sampler["denoise"]),
            (6, 1.0, "euler", "simple", 1.0),
        )

    def test_the_pages_complete_request_is_accepted(self) -> None:
        inventory = _inventory(diffusion_models=[PAGE_REQUEST["checkpoint_name"]])
        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=inventory):
            request = normalize_txt2img_request(dict(PAGE_REQUEST))

        self.assertEqual((request.width, request.height, request.steps, request.cfg_scale), (2048, 2048, 6, 1.0))
        self.assertEqual(_only(_graph(request), "UNETLoader")[1]["unet_name"], PAGE_REQUEST["checkpoint_name"])

    def test_a_chosen_template_lora_loads_on_the_model_only(self) -> None:
        workflow = _graph(_request(template_lora_enabled=True, template_lora_name=LORA))

        lora_id, lora = _only(workflow, "LoraLoaderModelOnly")
        self.assertEqual(lora["lora_name"], LORA)
        self.assertEqual(_only(workflow, "KSampler")[1]["model"], [lora_id, 0])

    def test_sizes_up_to_20_mp_in_steps_of_32(self) -> None:
        for width, height in ((2720, 1536), (5472, 3072), (6272, 2688)):
            with self.subTest(size=(width, height)):
                request = _request(width=width, height=height)
                self.assertEqual((request.width, request.height), (width, height))
        for width, height, message in ((6272, 3584, "at most 20 MP"), (2736, 1536, "divisible by 32")):
            with self.subTest(size=(width, height)), self.assertRaisesRegex(ValueError, message):
                _request(width=width, height=height)

    def test_refusals(self) -> None:
        cases = (
            ({"batch_size": 2}, "use Batch count"),
            ({"lora_name": LORA}, "chosen in the Lora tab"),
            ({"prompt": "harbour <lora:h3_style:1>"}, "remove the tag from the prompt"),
            ({"dtype_profile": "fp4"}, "Diffusion in Low Bits: set it to Automatic"),
            ({"prompt_enhancement_enabled": True}, "switch Prompt Enhancement off"),
            ({"template_lora_trigger_word": "synthetic trigger"}, "does not add a Trigger Word"),
            ({"template_lora_enabled": True}, "none is chosen"),
            ({"hires_enabled": True}, "Hires not available"),
        )
        for payload, message in cases:
            with self.subTest(payload=payload), self.assertRaisesRegex(ValueError, message):
                _request(**payload)

    def test_a_host_without_the_node_is_refused_by_name(self) -> None:
        request = _request()
        with mock.patch.dict(sys.modules, {"nodes": mock.Mock(NODE_CLASS_MAPPINGS={"KSampler": object})}):
            with self.assertRaisesRegex(ValueError, "MiniMaxH3ImageConditioning"):
                _graph(request)

    def test_png_info_knows_the_file(self) -> None:
        self.assertEqual(_infer_profile({"Model": MODEL, "Size-1": 2048}), "minimax_h3_image")
        self.assertNotEqual(_infer_profile({"Model": VIDEO_MODEL, "Size-1": 2048}), "minimax_h3_image")


class MiniMaxH3ImageFileRoleTests(unittest.TestCase):
    def test_a_file_of_the_users_own_is_accepted_and_a_neighbour_is_not(self) -> None:
        self.assertEqual(_request(checkpoint_name="my_h3_finetune.safetensors").checkpoint_name,
                         "my_h3_finetune.safetensors")
        for payload in ({"checkpoint_name": VIDEO_MODEL}, {"vae_name": VIDEO_VAE}):
            with self.subTest(payload=payload), self.assertRaisesRegex(ValueError, "belongs to another model"):
                _request(**payload)

    def test_another_profile_refuses_the_files(self) -> None:
        inventory = _inventory(
            diffusion_models=["qwen_image_2512_fp8_e4m3fn.safetensors", MODEL],
            text_encoders=["qwen_2.5_vl_7b_fp8_scaled.safetensors", ENCODER],
            vae=["qwen_image_vae.safetensors", VAE],
        )
        for payload in ({"checkpoint_name": MODEL}, {"vae_name": VAE}):
            with self.subTest(payload=payload), self.assertRaisesRegex(ValueError, "require profile 'minimax_h3_image'"):
                _request(inventory, profile="qwen_image", **payload)

    def test_the_files_change_no_other_profiles_default(self) -> None:
        own = {
            "diffusion_models": ["zz_unrelated.safetensors", "flux1-dev.safetensors", "qwen_image_2512_fp8_e4m3fn.safetensors"],
            "text_encoders": ["zz_unrelated.safetensors", "qwen_2.5_vl_7b_fp8_scaled.safetensors", "t5xxl.safetensors"],
            "vae": ["zz_unrelated.safetensors", "ae.safetensors", "qwen_image_vae.safetensors"],
        }
        # The H3 files first, where a first-of-the-list fallback would take them.
        added = {"diffusion_models": [MODEL], "text_encoders": [ENCODER], "vae": [VAE]}

        for minimal in (False, True):
            base = {key: values[:1] if minimal else values for key, values in own.items()}
            without = _inventory(**base)
            with_h3 = _inventory(**{key: added[key] + values for key, values in base.items()})
            for entry in list_family_template_manifest_entries():
                if entry.id == "minimax_h3_image":
                    continue
                with self.subTest(profile=entry.id, minimal=minimal):
                    self.assertEqual(self._defaults(entry.id, with_h3), self._defaults(entry.id, without))

    def _defaults(self, profile: str, inventory: ModelInventorySnapshot) -> tuple:
        return (
            resolve_primary_model_selector_context(profile, inventory)[2],
            resolve_text_encoder_selector_context(profile, inventory),
            resolve_aux_text_encoder_selector_context(profile, inventory),
            resolve_vae_selector_context(profile, inventory),
            resolve_template_lora_selector_context(profile, inventory),
        )

    def test_the_global_defaults_skip_the_files(self) -> None:
        names = {"vae": [VAE, "sdxl_vae.safetensors"], "text_encoders": [ENCODER, "clip_l.safetensors"]}
        folders = mock.Mock()
        folders.get_filename_list = lambda name: names.get(name, [])

        snapshot = _build_inventory_snapshot(folders)

        self.assertEqual((snapshot.default_vae, snapshot.default_text_encoder),
                         ("sdxl_vae.safetensors", "clip_l.safetensors"))


if __name__ == "__main__":
    unittest.main()
