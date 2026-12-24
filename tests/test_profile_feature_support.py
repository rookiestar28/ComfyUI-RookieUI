from __future__ import annotations

import asyncio
import dataclasses
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from rookieui.contracts.family_template_manifest import list_family_template_manifest_entries
from rookieui.services import xyz_plot_sessions
from rookieui.services.img2img import normalize_img2img_request
from rookieui.services.model_inventory import ModelInventorySnapshot
from rookieui.services.txt2img import normalize_txt2img_request
from rookieui.services.workflow_translation import translate_txt2img_request
from rookieui.services.xyz_plot_axes import build_xyz_plot_axes_payload
from rookieui.services.xyz_plot_estimate import build_xyz_plot_estimate_payload

# A hand-written copy of the support table. It guards the manifest itself, so do not derive it.
SD_PROFILES = ("sd15", "sdxl", "pony", "illustrious", "noob")
PLAIN_AUGMENTED = ("anima", "z_image", "hidream_i1_fast", "hidream_i1_full", "hidream_i1_dev_fp8")
AUGMENTED = (*PLAIN_AUGMENTED, "z_image_turbo")
SUPPORT = {
    **{profile: {"hires", "controlnet", "adetailer"} for profile in SD_PROFILES},
    **{profile: {"hires", "adetailer"} for profile in PLAIN_AUGMENTED},
    "z_image_turbo": {"hires", "controlnet", "adetailer"},
}
LABELS = {"hires": "Hires", "controlnet": "ControlNet", "adetailer": "ADetailer"}
CONTROLNET_MODEL = "control_v11p_sd15_canny.safetensors"
CONTROLNET_UNIT = {"enabled": True, "module": "canny", "model": CONTROLNET_MODEL, "image_asset": "synthetic.png"}
DETAIL_UNIT = {"enabled": True, "detector": "face_yolov8n.pt"}
FEATURES = {
    "hires": {"hires_enabled": True},
    "controlnet": {"controlnet_units": [CONTROLNET_UNIT]},
    "adetailer": {"adetailer": {"enabled": True, "units": [DETAIL_UNIT]}},
}
INACTIVE = {"controlnet_units": [{"enabled": False}], "adetailer": {"enabled": True, "units": []}}
DSL_PROMPT = "hero AND villain BREAK [calm:chaos:0.4]"
LOADER_CLASSES = ("UNETLoader", "CLIPLoader", "QuadrupleCLIPLoader", "VAELoader")


def _inventory(profile: str) -> ModelInventorySnapshot:
    if profile.startswith("qwen_image_21"):
        return ModelInventorySnapshot(
            source="host",
            diffusion_models=["qwen_image_2.1_int8_convrot.safetensors"],
            text_encoders=["qwen3vl_8b_int8_convrot.safetensors"],
            vae=["qwen_image_2.1_vae_bf16.safetensors"],
            controlnet=[CONTROLNET_MODEL],
        )
    if profile == "minimax_h3_image":
        return ModelInventorySnapshot(
            source="host",
            diffusion_models=["synthetic/minimax_h3_image_pruned_int8_convrot.safetensors"],
            text_encoders=["qwen3vl_32b_minimax_h3_int8_convrot.safetensors"],
            vae=["minimax_h3_image_vae_fp16.safetensors"],
            controlnet=[CONTROLNET_MODEL],
        )
    if profile.startswith("moss_image"):
        return ModelInventorySnapshot(
            source="host",
            diffusion_models=[f"moss/{profile}_int8_convrot.safetensors"],
            text_encoders=["moss/qwen3.5_9b_int8_convrot.safetensors"],
            vae=["shared/flux2-vae_small.safetensors"],
            controlnet=[CONTROLNET_MODEL],
        )
    return ModelInventorySnapshot(
        source="fallback",
        checkpoints=["synthetic/base.safetensors"],
        diffusion_models=[
            f"synthetic/{name}.safetensors"
            for name in (
                "flux1-dev", "flux1-krea-dev_fp8_scaled", "flux2_dev_fp8mixed", "ideogram4_unconditional_fp8_scaled",
                "ideogram4_fp8_scaled", "krea2_turbo_fp8_scaled", "qwen_image_2512_fp8_e4m3fn", "flux-2-klein-4b",
                "flux-2-klein-base-4b", "flux-2-klein-9b-fp8", "flux-2-klein-base-9b-fp8", "anima-preview3-base",
                "Chroma1-HD-fp8mixed", "ernie-image", "ernie-image-turbo", "hidream_i1_dev_fp8", "hidream_i1_fast_fp8",
                "hidream_i1_full_fp8", "longcat_image_bf16", "z_image_bf16", "z_image_turbo_bf16",
            )
        ],
        vae=["ae.safetensors", "qwen_image_vae.safetensors", "flux2-vae.safetensors", "full_encoder_small_decoder.safetensors"],
        text_encoders=[
            f"{name}.safetensors"
            for name in (
                "ernie-image-prompt-enhancer", "clip_l", "clip_l_hidream", "clip_g_hidream", "llama_3.1_8b_instruct_fp8_scaled", "ministral-3-3b",
                "mistral_3_small_flux2_bf16", "qwen3vl_4b_fp8_scaled", "qwen3vl_8b_fp8_scaled",
                "qwen_2.5_vl_7b_fp8_scaled", "qwen_3_06b_base", "qwen_3_4b", "qwen_3_8b_fp8mixed", "t5xxl_fp16",
                "t5xxl_fp8_e4m3fn_scaled",
            )
        ],
        controlnet=[CONTROLNET_MODEL],
    )


def _payload(profile: str, **extra: object) -> dict[str, object]:
    return {"profile": profile, "prompt": "synthetic", "seed": 1, **extra}


def _refusal(action) -> str | None:
    try:
        action()
    except ValueError as exc:
        return str(exc)
    return None


def _samplers(workflow: dict) -> list[dict]:
    return [node for node in workflow.values() if node["class_type"] == "KSampler"]


def _base_sampler(workflow: dict) -> dict:
    return next(
        node for node in _samplers(workflow)
        if workflow[node["inputs"]["latent_image"][0]]["class_type"].startswith("Empty")
    )


def _base_pass(workflow: dict) -> dict:
    inputs = _base_sampler(workflow)["inputs"]
    model = workflow[inputs["model"][0]]
    positive = workflow[inputs["positive"][0]]
    return {
        "loaders": sorted(
            (node["class_type"], json.dumps(node["inputs"], sort_keys=True))
            for node in workflow.values()
            if node["class_type"] in LOADER_CLASSES
        ),
        "model": (model["class_type"], model["inputs"].get("shift")),
        "sampling": {name: inputs[name] for name in ("seed", "steps", "cfg", "sampler_name", "scheduler", "denoise")},
        "positive": (positive["class_type"], positive["inputs"]["text"]),
    }


class _Base(unittest.TestCase):
    def setUp(self) -> None:
        for target in ("rookieui.services.controlnet.resolve_asset_path", "rookieui.services.img2img.resolve_asset_path"):
            patcher = mock.patch(target, return_value=Path(__file__))
            patcher.start()
            self.addCleanup(patcher.stop)
        self.entries = list_family_template_manifest_entries()

    def normalize(self, profile: str, surface: str = "txt2img", **extra: object):
        payload = _payload(profile, **extra)
        if surface == "img2img":
            payload.setdefault("image_asset", "synthetic.png")
        normalizer = normalize_txt2img_request if surface == "txt2img" else normalize_img2img_request
        with mock.patch(f"rookieui.services.{surface}.discover_model_inventory", return_value=_inventory(profile)):
            return normalizer(payload)

    def translate(self, profile: str, **extra: object):
        return translate_txt2img_request(self.normalize(profile, **extra))

    def hires_refusal(self, profile: str) -> str:
        return next(f"Hires not available with {entry.title}." for entry in self.entries if entry.id == profile)

    def estimate_refusal(self, profile: str, surface: str, **extra: object) -> str | None:
        return _refusal(lambda: build_xyz_plot_estimate_payload({
            "mode": surface,
            "base_request": _payload(profile, **extra),
            "axes": [{"axis_id": "steps", "values": "20"}],
        }))


class ProfileSupportMatrixTests(_Base):
    def _expected(self, entry, surface: str, feature: str) -> str | None:
        if surface == "txt2img" and entry.image_edit_profile:
            return f"{entry.title} is an image-edit model. Use it in Img2Img."
        if feature in SUPPORT.get(entry.id, set()):
            return None
        return f"{LABELS[feature]} not available with {entry.title}."

    def _surfaces(self, entry) -> tuple[str, ...]:
        if entry.id in SD_PROFILES or entry.image_edit_profile:
            return ("txt2img", "img2img")
        return ("txt2img",)

    def test_manifest_support_list_matches_the_declared_table(self) -> None:
        for entry in self.entries:
            with self.subTest(profile=entry.id):
                self.assertEqual(set(entry.supported_adjuncts), SUPPORT.get(entry.id, set()))
                self.assertEqual(entry.controlnet_unit_limit, 1 if entry.id == "z_image_turbo" else 0)

    def test_every_profile_feature_and_surface_through_the_normalizers_and_xyz(self) -> None:
        for entry in self.entries:
            for surface in self._surfaces(entry):
                for feature, extra in FEATURES.items():
                    expected = self._expected(entry, surface, feature)
                    with self.subTest(profile=entry.id, surface=surface, feature=feature):
                        self.assertEqual(_refusal(lambda: self.normalize(entry.id, surface, **extra)), expected)
                        self.assertEqual(self.estimate_refusal(entry.id, surface, **extra), expected)

    def test_profiles_without_an_img2img_surface_stay_refused_there(self) -> None:
        for entry in self.entries:
            if "img2img" in self._surfaces(entry):
                continue
            with self.subTest(profile=entry.id):
                self.assertIsNotNone(_refusal(lambda: self.normalize(entry.id, "img2img")))

    def test_every_refusal_text_fits_in_120_characters(self) -> None:
        everything = {key: value for extra in FEATURES.values() for key, value in extra.items()}
        # Z-Image Turbo takes all three at once, so it is asked for what it still refuses: a second unit.
        second_unit = {**everything, "controlnet_units": [CONTROLNET_UNIT, CONTROLNET_UNIT]}
        for entry in self.entries:
            for surface in self._surfaces(entry):
                extra = second_unit if entry.id == "z_image_turbo" else everything
                message = _refusal(lambda: self.normalize(entry.id, surface, **extra))
                with self.subTest(profile=entry.id, surface=surface):
                    if entry.id not in SD_PROFILES:
                        self.assertIsNotNone(message)
                        self.assertLessEqual(len(message), 120)

    def test_light_check_and_normalizer_agree_on_aliases_flags_and_overrides(self) -> None:
        override = {**DETAIL_UNIT, "use_checkpoint": True, "checkpoint_name": "synthetic/other.safetensors"}
        alias_unit = {"enabled": True, "module": "canny", "model": CONTROLNET_MODEL, "image": "synthetic.png"}
        alias = {"alwayson_scripts": {"ControlNet": {"args": [alias_unit]}}}
        cases = (
            ("flux", alias),
            ("zit", alias),
            ("zit", {**alias, "hires_enabled": True}),
            ("flux", {"alwayson_scripts": {"controlnet": {"args": [{"enabled": "false"}]}}}),
            ("anima", {"hires_enabled": "true"}),
            ("flux 2 dev", {"hires_enabled": True}),
            ("anima", {"adetailer": {"enabled": True, "units": [override]}}),
            ("sdxl", {"adetailer": {"enabled": True, "units": [override]}}),
        )
        for profile, extra in cases:
            with self.subTest(profile=profile, extra=sorted(extra)):
                self.assertEqual(
                    self.estimate_refusal(profile, "txt2img", **extra),
                    _refusal(lambda: self.normalize(profile, **extra)),
                )

    def test_light_check_and_normalizer_agree_on_the_unit_limit_and_a_skipped_adetailer(self) -> None:
        # Nine units: the ninth is cut off before anything is counted.
        over_limit = {"controlnet_units": [{"enabled": False}] * 8 + [CONTROLNET_UNIT]}
        self.assertIsNone(_refusal(lambda: self.normalize("flux", **over_limit)))
        self.assertIsNone(self.estimate_refusal("flux", "txt2img", **over_limit))
        skipped = {"adetailer": {"enabled": True, "skip_img2img": True, "units": [DETAIL_UNIT]}}
        self.assertIsNone(_refusal(lambda: self.normalize("qwen_image_edit", "img2img", **skipped)))
        self.assertIsNone(self.estimate_refusal("qwen_image_edit", "img2img", **skipped))

    def test_the_light_check_knows_every_axis_that_switches_a_feature_on(self) -> None:
        # Imported here so that the rest of this file still runs against a tree without the module.
        from rookieui.services.profile_features import _HIRES_AXIS_IDS

        values = {
            "seed": 1,
            "steps": 1,
            "cfg_scale": 1.0,
            "sampler": "euler",
            "scheduler": "normal",
            "checkpoint_name": "synthetic.safetensors",
            "vae": "synthetic.safetensors",
            "clip_skip": 1,
            "size": {"width": 512, "height": 512},
            "denoising_strength": 0.5,
            "hires_steps": 1,
            "hires_upscaler": "bilinear",
            "prompt_sr": {"source": "synthetic", "target": "other"},
            "prompt_order": ["synthetic"],
        }
        runnable = {
            axis_id
            for axis_id, axis in build_xyz_plot_axes_payload()["axes"].items()
            if axis["session_runner_support"]
        }
        self.assertEqual(set(values), runnable)  # A new axis needs a value here, then this check covers it.
        switches_hires = set()
        for axis_id, value in values.items():
            request: dict[str, object] = {"prompt": "synthetic"}
            xyz_plot_sessions._apply_axis_binding(request, {"axis_id": axis_id, "value": value}, mode="img2img")
            if request.get("hires_enabled"):
                switches_hires.add(axis_id)
            with self.subTest(axis=axis_id):
                self.assertEqual(set(request) & {"controlnet_units", "alwayson_scripts", "adetailer"}, set())
        self.assertEqual(switches_hires, set(_HIRES_AXIS_IDS))

    def test_adetailer_checkpoint_override_is_refused_on_supported_non_sd_profiles(self) -> None:
        unit = {**DETAIL_UNIT, "use_checkpoint": True, "checkpoint_name": "synthetic/other.safetensors"}
        extra = {"adetailer": {"enabled": True, "units": [unit]}}
        titles = {entry.id: entry.title for entry in self.entries}
        # Z-Image Turbo loads a unit's own diffusion model: tests/test_adetailer_unit_diffusion_model.py.
        for profile in PLAIN_AUGMENTED:
            with self.subTest(profile=profile):
                self.assertEqual(
                    _refusal(lambda: self.normalize(profile, **extra)),
                    f"ADetailer checkpoint override is not available with {titles[profile]}.",
                )
        self.assertIsNone(_refusal(lambda: self.normalize("sdxl", **extra)))

    def test_adetailer_own_controlnet_counts_as_controlnet(self) -> None:
        custom = {**DETAIL_UNIT, "controlnet": {"mode": "custom", "module": "canny", "model": CONTROLNET_MODEL}}
        passthrough = {**DETAIL_UNIT, "controlnet": {"mode": "passthrough"}}
        titles = {entry.id: entry.title for entry in self.entries}
        for profile in (*SD_PROFILES, *AUGMENTED):
            alone = {"adetailer": {"enabled": True, "units": [passthrough]}}
            own = {"adetailer": {"enabled": True, "units": [custom]}}
            with_primary = {**alone, "controlnet_units": [CONTROLNET_UNIT]}
            if profile in SD_PROFILES:
                expected_own = expected_repeat = None
            elif profile == "z_image_turbo":
                # The primary unit of this case uses Canny, so it can be repeated.
                expected_own = f"ADetailer cannot use its own ControlNet model on {titles[profile]}."
                expected_repeat = None
            else:
                expected_own = expected_repeat = f"ControlNet not available with {titles[profile]}."
            with self.subTest(profile=profile):
                self.assertEqual(_refusal(lambda: self.normalize(profile, **own)), expected_own)
                self.assertEqual(_refusal(lambda: self.normalize(profile, **with_primary)), expected_repeat)
                self.assertIsNone(_refusal(lambda: self.normalize(profile, **alone)))

    def test_z_image_turbo_takes_one_controlnet_unit(self) -> None:
        extra = {"controlnet_units": [CONTROLNET_UNIT, CONTROLNET_UNIT]}
        expected = "Z-Image Turbo ControlNet currently supports exactly one enabled unit."
        self.assertEqual(_refusal(lambda: self.normalize("z_image_turbo", **extra)), expected)
        self.assertEqual(self.estimate_refusal("z_image_turbo", "txt2img", **extra), expected)

    def test_moss_and_qwen21_accept_adetailer_without_an_active_unit(self) -> None:
        extra = {"adetailer": {"enabled": True, "units": []}}
        for profile in ("moss_image_base", "moss_image_sft", "qwen_image_21"):
            with self.subTest(profile=profile):
                self.assertIsNone(_refusal(lambda: self.normalize(profile, **extra)))

    def test_translation_refuses_instead_of_falling_back(self) -> None:
        request = dataclasses.replace(self.normalize("flux"), hires_enabled=True)
        self.assertEqual(_refusal(lambda: translate_txt2img_request(request)), self.hires_refusal("flux"))


class ProfileFeatureGraphTests(_Base):
    def test_flux_disabled_controlnet_unit_keeps_the_official_graph(self) -> None:
        plain = self.translate("flux")
        configured = self.translate("flux", controlnet_units=[{"enabled": False}])
        self.assertEqual(configured.workflow_kind, "txt2img-flux")
        self.assertEqual(configured.workflow, plain.workflow)

    def test_flux_hires_is_refused(self) -> None:
        self.assertEqual(
            _refusal(lambda: self.translate("flux", hires_enabled=True)), self.hires_refusal("flux")
        )

    def test_krea2_hires_is_refused(self) -> None:
        self.assertEqual(
            _refusal(lambda: self.translate("krea2_turbo", hires_enabled=True)), self.hires_refusal("krea2_turbo")
        )

    def test_moss_disabled_controlnet_unit_keeps_the_native_graph(self) -> None:
        configured = self.translate("moss_image_base", controlnet_units=[{"enabled": False}])
        self.assertEqual(configured.workflow_kind, "txt2img-moss_image_base")
        self.assertEqual(configured.workflow, self.translate("moss_image_base").workflow)

    def test_inactive_features_change_no_non_sd_graph(self) -> None:
        for entry in self.entries:
            if entry.id in SD_PROFILES or entry.image_edit_profile:
                continue
            with self.subTest(profile=entry.id):
                self.assertEqual(
                    self.translate(entry.id, **INACTIVE).workflow,
                    self.translate(entry.id).workflow,
                )

    def test_z_image_hires_keeps_the_shift(self) -> None:
        workflow = self.translate("z_image", shift=5.0, hires_enabled=True).workflow
        model = workflow[_base_sampler(workflow)["inputs"]["model"][0]]
        self.assertEqual((model["class_type"], model["inputs"]["shift"]), ("ModelSamplingAuraFlow", 5.0))

    def test_supported_pairs_keep_the_official_base_pass_and_every_later_pass(self) -> None:
        for profile in AUGMENTED:
            for feature in ("hires", "adetailer"):
                for prompt in ("synthetic", DSL_PROMPT):
                    with self.subTest(profile=profile, feature=feature, prompt=prompt):
                        official = self.translate(profile, prompt=prompt).workflow
                        workflow = self.translate(profile, prompt=prompt, **FEATURES[feature]).workflow
                        self.assertEqual(_base_pass(workflow), _base_pass(official))
                        self._assert_every_pass_stays_native(workflow, prompt)

    def _assert_every_pass_stays_native(self, workflow: dict, prompt: str) -> None:
        samplers = _samplers(workflow)
        self.assertEqual(len(samplers), 2)
        model_ref = _base_sampler(workflow)["inputs"]["model"]
        for sampler in samplers:
            self.assertEqual(sampler["inputs"]["model"], model_ref)
        clip_id = next(
            node_id for node_id, node in workflow.items()
            if node["class_type"] in ("CLIPLoader", "QuadrupleCLIPLoader")
        )
        encoders = [node for node in workflow.values() if "TextEncode" in node["class_type"]]
        self.assertEqual({node["class_type"] for node in encoders}, {"CLIPTextEncode"})
        for encoder in encoders:
            self.assertEqual(encoder["inputs"]["clip"], [clip_id, 0])
            self.assertIn(encoder["inputs"]["text"], {prompt, ""})
        self.assertNotIn("ConditioningCombine", {node["class_type"] for node in workflow.values()})

    def test_without_a_diffusion_model_the_older_graph_is_unchanged_and_the_check_still_applies(self) -> None:
        empty = ModelInventorySnapshot(source="fallback")
        with mock.patch("rookieui.services.txt2img.discover_model_inventory", return_value=empty):
            augmented = normalize_txt2img_request(_payload("anima", hires_enabled=True))
            classes = {node["class_type"] for node in translate_txt2img_request(augmented).workflow.values()}
            self.assertIn("CLIPTextEncodeSDXL", classes)
            self.assertEqual(
                _refusal(lambda: normalize_txt2img_request(_payload("flux", hires_enabled=True))),
                self.hires_refusal("flux"),
            )


class ProfileFeatureXyzTests(_Base):
    def setUp(self) -> None:
        super().setUp()
        runtime = tempfile.TemporaryDirectory()
        self.addCleanup(runtime.cleanup)
        environment = mock.patch.dict(os.environ, {"ROOKIEUI_XYZ_PLOT_RUNTIME_ROOT": runtime.name}, clear=False)
        environment.start()
        self.addCleanup(environment.stop)
        xyz_plot_sessions.reset_xyz_plot_session_store_for_tests()

    def test_xyz_hires_axis_on_flux_is_refused_before_anything_is_stored(self) -> None:
        payload = {
            "mode": "txt2img",
            "base_request": _payload("flux"),
            "axes": [{"axis_id": "hires_steps", "values": "4"}],
        }
        prompt_server = mock.Mock()
        self.assertEqual(
            _refusal(lambda: asyncio.run(xyz_plot_sessions.execute_xyz_plot_run(payload, prompt_server))),
            self.hires_refusal("flux"),
        )
        self.assertEqual(xyz_plot_sessions._load_xyz_plot_store()["sessions"], {})
        prompt_server.prompt_queue.put.assert_not_called()
        self.assertEqual(_refusal(lambda: build_xyz_plot_estimate_payload(payload)), self.hires_refusal("flux"))


if __name__ == "__main__":
    unittest.main()
