"""A profile's default text encoder and VAE: its official files first, and never a file of another family."""

from __future__ import annotations

import unittest
from unittest import mock

from rookieui.services.img2img import normalize_img2img_request
from rookieui.services.model_inventory import (
    ModelInventorySnapshot,
    resolve_text_encoder_selector_context,
    resolve_vae_selector_context,
)
from rookieui.services.txt2img import normalize_txt2img_request

# The file names of one real installation, with neutral stand-ins where a name says more than the family.
VAE = [
    "Flux-Krea-vae.safetensors", "LongCat-Video-Avatar-vae.safetensors", "SD15\\kl-f8-anime2.vae.pt",
    "Wan21_FlashVSR_TCDecoder_fp32.safetensors", "Wan21_VAE_bf16.safetensors", "ae.safetensors",
    "flux2-vae.safetensors", "flux2-vae_small.safetensors", "minimax_h3_image_vae_fp16.safetensors",
    "qwenImageVAESynthetic_fp32.safetensors", "qwen_image_21_Synthetic_vae_bf16.safetensors",
    "qwen_image_21_vae_bf16.safetensors", "qwen_image_vae.safetensors", "sdxl_vae.safetensors",
    "wan_2.1_vae.safetensors",
]
TEXT_ENCODERS = [
    "Qwen2.5-VL-7B-Synthetic-Caption_FP8.safetensors", "clip_g.safetensors", "clip_l.safetensors",
    "ernie-image-prompt-enhancer.safetensors", "gemma_3_12B_it_fp8_e4m3fn.safetensors", "ministral-3-3b.safetensors",
    "qwen3.5_9b_int8_convrot.safetensors", "qwen3_06b_base.safetensors", "qwen3_4b.safetensors",
    "qwen3_4b_fp8_mixed.safetensors", "qwen3vl-4b-synthetic.safetensors", "qwen3vl-8B-synthetic_int8.safetensors",
    "qwen3vl_32b_synthetic_int8_convrot.safetensors", "qwen3vl_4b_fp8_scaled.safetensors",
    "qwen3vl_8b_int8_convrot.safetensors", "qwen_2.5_vl_7b_fp8_scaled.safetensors", "qwen_3_8b_fp8mixed.safetensors",
    "t5xxl_fp8_e4m3fn.safetensors", "umt5_xxl_fp16.safetensors",
]
FOREIGN_VAE = [
    "LongCat-Video-Avatar-vae.safetensors", "SD15\\kl-f8-anime2.vae.pt", "Wan21_FlashVSR_TCDecoder_fp32.safetensors",
    "Wan21_VAE_bf16.safetensors", "minimax_h3_image_vae_fp16.safetensors", "sdxl_vae.safetensors",
    "wan_2.1_vae.safetensors",
]
FOREIGN_TEXT_ENCODERS = [
    "clip_g.safetensors", "gemma_3_12B_it_fp8_e4m3fn.safetensors", "umt5_xxl_fp16.safetensors",
    "qwen3vl_32b_synthetic_int8_convrot.safetensors",
]

QWEN_VL = "qwen_2.5_vl_7b_fp8_scaled.safetensors"
QWEN_VAE = "qwen_image_vae.safetensors"
CLIP_AND_T5 = "clip_l.safetensors|t5xxl_fp8_e4m3fn.safetensors"
EXPECTED = {
    "anima": ("qwen3_06b_base.safetensors", QWEN_VAE),
    "chroma": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "ernie_image": ("ministral-3-3b.safetensors", "flux2-vae.safetensors"),
    "ernie_image_turbo": ("ministral-3-3b.safetensors", "flux2-vae.safetensors"),
    "flux": (CLIP_AND_T5, "ae.safetensors"),
    "flux_krea_dev": (CLIP_AND_T5, "ae.safetensors"),
    "flux2_dev": ("", "flux2-vae.safetensors"),
    "ideogram4": ("qwen3vl-8B-synthetic_int8.safetensors", "flux2-vae.safetensors"),
    "krea2_turbo": ("qwen3vl_4b_fp8_scaled.safetensors", QWEN_VAE),
    "klein_4b": ("qwen3_4b.safetensors", "flux2-vae.safetensors"),
    "klein_9b": ("qwen_3_8b_fp8mixed.safetensors", "flux2-vae.safetensors"),
    # HiDream takes four encoders; with only one of them installed the single file is offered, as before.
    "hidream_i1_dev_fp8": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "hidream_i1_fast": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "hidream_i1_full": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "longcat_image": (QWEN_VL, "ae.safetensors"),
    "qwen_image": (QWEN_VL, QWEN_VAE),
    "qwen_image_edit": (QWEN_VL, QWEN_VAE),
    "qwen_image_edit_2511": (QWEN_VL, QWEN_VAE),
    "firered_image_edit": (QWEN_VL, QWEN_VAE),
    "firered_image_edit_lightning": (QWEN_VL, QWEN_VAE),
    "flux_kontext_dev_edit": (CLIP_AND_T5, "ae.safetensors"),
    "flux2_image_edit": ("", "flux2-vae.safetensors"),
    "klein_9b_kv_image_edit": ("qwen_3_8b_fp8mixed.safetensors", "flux2-vae.safetensors"),
    "longcat_image_edit": (QWEN_VL, "ae.safetensors"),
    "z_image": ("qwen3_4b.safetensors", "ae.safetensors"),
    "z_image_turbo": ("qwen3_4b.safetensors", "ae.safetensors"),
}
HIDREAM = "clip_l_hidream.safetensors|clip_g_hidream.safetensors|t5xxl_fp8_e4m3fn_scaled.safetensors|" \
    "llama_3.1_8b_instruct_fp8_scaled.safetensors"
# The files the official templates name, where the installation above has another one or none.
OFFICIAL = {
    "anima": ("qwen_3_06b_base.safetensors", QWEN_VAE),
    "chroma": ("t5xxl_fp8_e4m3fn_scaled.safetensors", "ae.safetensors"),
    "flux": ("clip_l.safetensors|t5xxl_fp16.safetensors", "ae.safetensors"),
    "flux2_dev": ("mistral_3_small_flux2_bf16.safetensors", "full_encoder_small_decoder.safetensors"),
    "ideogram4": ("qwen3vl_8b_fp8_scaled.safetensors", "flux2-vae.safetensors"),
    "klein_4b": ("qwen_3_4b.safetensors", "flux2-vae.safetensors"),
    "klein_9b": ("qwen_3_8b_fp8mixed.safetensors", "full_encoder_small_decoder.safetensors"),
    "hidream_i1_full": (HIDREAM, "ae.safetensors"),
    "flux_kontext_dev_edit": ("clip_l.safetensors|t5xxl_fp8_e4m3fn_scaled.safetensors", "ae.safetensors"),
    "z_image": ("qwen_3_4b.safetensors", "ae.safetensors"),
    "z_image_turbo": ("qwen_3_4b.safetensors", "ae.safetensors"),
}
# Other spellings that must keep giving a file when the official name is not installed.
OTHER_SPELLINGS = {
    "anima": ("qwen_3_06b_base.safetensors", "qwen-image\\qwen_image_vae_fp16.safetensors"),
    "z_image_turbo": ("qwen_3_4b.safetensors", "ae.sft"),
    "qwen_image": ("qwen2.5-vl-7b_fp8.safetensors", "qwen_image_vae_fp16.safetensors"),
    "klein_9b": ("qwen_3_8b.safetensors", "full_encoder_small_decoder.safetensors"),
    "flux": ("clip_l.safetensors|t5xxl_fp16.safetensors", "Flux\\ae.safetensors"),
}

# Spellings that already gave a file before official names were looked for. The encoder field is hidden on most of
# these profiles, so a user could not repair a default that is lost.
FLUX1_VAE_PROFILES = (
    "z_image", "z_image_turbo", "chroma", "longcat_image", "longcat_image_edit",
    "hidream_i1_dev_fp8", "hidream_i1_fast", "hidream_i1_full",
)
QWEN_VL_PROFILES = (
    "qwen_image", "qwen_image_edit", "qwen_image_edit_2511", "firered_image_edit",
    "firered_image_edit_lightning", "longcat_image", "longcat_image_edit",
)
VAE_SPELLINGS = (
    (FLUX1_VAE_PROFILES, ("Flux-Krea-vae.safetensors", "flux_vae.safetensors", "flux1-ae.safetensors")),
    ((*FLUX1_VAE_PROFILES, "flux", "flux_krea_dev", "flux_kontext_dev_edit"), ("ae_fp16.safetensors",)),
    (("klein_4b",), ("flux-2-vae.safetensors",)),
)
TEXT_ENCODER_SPELLINGS = (
    (("z_image", "z_image_turbo", "klein_4b"), ("Qwen3-4B.safetensors",)),
    (("klein_9b",), ("Qwen3-8B.safetensors",)),
    (("anima",), ("Qwen3-0.6B.safetensors", "qwen3_0.6b.safetensors")),
    (QWEN_VL_PROFILES, ("qwen2.5_vl_7b.safetensors", "qwen_2.5-vl-7b.safetensors")),
    (("chroma",), ("t5-v1_1-xxl.safetensors",)),
)


def _defaults(profile_id: str, text_encoders: list[str], vae: list[str]) -> tuple[str, str]:
    inventory = ModelInventorySnapshot(source="host", text_encoders=text_encoders, vae=vae)
    return (
        resolve_text_encoder_selector_context(profile_id, inventory),
        resolve_vae_selector_context(profile_id, inventory),
    )


class DefaultModelFileTests(unittest.TestCase):
    def test_every_profile_gets_its_own_files_from_an_installation_that_has_many(self) -> None:
        for profile_id, expected in EXPECTED.items():
            with self.subTest(profile_id=profile_id):
                self.assertEqual(_defaults(profile_id, TEXT_ENCODERS, VAE), expected)

    def test_the_official_files_win_in_any_order(self) -> None:
        for profile_id, (text_encoders, vae) in OFFICIAL.items():
            installed = (TEXT_ENCODERS + text_encoders.split("|"), VAE + [vae])
            for encoders, vaes in (installed, (installed[0][::-1], installed[1][::-1])):
                with self.subTest(profile_id=profile_id, first=encoders[0]):
                    self.assertEqual(_defaults(profile_id, encoders, vaes), (text_encoders, vae))

    def test_files_of_other_families_are_never_the_default(self) -> None:
        for profile_id in EXPECTED:
            with self.subTest(profile_id=profile_id):
                self.assertEqual(_defaults(profile_id, FOREIGN_TEXT_ENCODERS, FOREIGN_VAE), ("", ""))

    def test_other_spellings_still_give_a_file(self) -> None:
        for profile_id, (text_encoders, vae) in OTHER_SPELLINGS.items():
            with self.subTest(profile_id=profile_id):
                self.assertEqual(_defaults(profile_id, text_encoders.split("|"), [vae]), (text_encoders, vae))

    def test_spellings_that_gave_a_file_still_do(self) -> None:
        for profiles, names in VAE_SPELLINGS:
            for profile_id in profiles:
                for name in names:
                    with self.subTest(profile_id=profile_id, name=name):
                        self.assertEqual(_defaults(profile_id, [], [name])[1], name)
        for profiles, names in TEXT_ENCODER_SPELLINGS:
            for profile_id in profiles:
                for name in names:
                    with self.subTest(profile_id=profile_id, name=name):
                        self.assertEqual(_defaults(profile_id, [name], [])[0], name)

    def test_the_looser_spelling_rule_lets_no_other_family_in(self) -> None:
        for profile_id in (*FLUX1_VAE_PROFILES, "flux", "flux_krea_dev", "flux_kontext_dev_edit"):
            with self.subTest(profile_id=profile_id):
                flux2 = ["flux2-vae.safetensors", "flux-2-klein-vae.safetensors"]
                self.assertEqual(_defaults(profile_id, [], flux2)[1], "")
        # "int8_bf16" is not an 8B model, and UMT5 is not T5.
        self.assertEqual(_defaults("ideogram4", ["qwen3vl_4b_int8_bf16.safetensors"], [])[0], "")
        for profile_id in ("chroma", "flux"):
            with self.subTest(profile_id=profile_id):
                self.assertEqual(_defaults(profile_id, ["umt5_xxl_fp16.safetensors"], [])[0], "")


class MissingFileMessageTests(unittest.TestCase):
    """The encoder and VAE fields are hidden on most profiles, so the message has to name the file to install."""

    # Each surface with a profile it exposes: (surface, profile, model, official encoder, official VAE).
    NAMED = (
        ("txt2img", "anima", "anima\\anima-preview3-base.safetensors",
         "qwen_3_06b_base.safetensors", "qwen_image_vae.safetensors"),
        ("img2img", "qwen_image_edit_2511", "Qwen\\qwen_image_edit_2511_bf16.safetensors",
         QWEN_VL, QWEN_VAE),
    )

    def _message(self, surface: str, profile_id: str, model: str, text_encoders: list[str], vae: list[str]) -> str:
        inventory = ModelInventorySnapshot(
            source="host", diffusion_models=[model], text_encoders=text_encoders, vae=vae,
        )
        normalize = normalize_txt2img_request if surface == "txt2img" else normalize_img2img_request
        payload = {"profile": profile_id, "prompt": "a lake", "seed": 1}
        if surface == "img2img":
            payload["image_asset"] = "input-image"
        with mock.patch(f"rookieui.services.{surface}.discover_model_inventory", return_value=inventory), \
                mock.patch("rookieui.services.img2img.resolve_asset_path"):
            with self.assertRaises(ValueError) as caught:
                normalize(payload)
        return str(caught.exception)

    def test_the_message_names_the_official_file_to_install(self) -> None:
        for surface, profile_id, model, official_text_encoder, official_vae in self.NAMED:
            for field, text_encoders, official in (
                ("text_encoder_name", FOREIGN_TEXT_ENCODERS, official_text_encoder),
                ("vae_name", [official_text_encoder], official_vae),
            ):
                with self.subTest(surface=surface, field=field):
                    self.assertEqual(
                        self._message(surface, profile_id, model, text_encoders, FOREIGN_VAE),
                        f"{field} requires a family-specific host selector for profile '{profile_id}'. "
                        f"Install '{official}' or another file of the same model.",
                    )

    def test_a_profile_that_needs_several_encoders_names_each(self) -> None:
        self.assertEqual(
            self._message("txt2img", "flux", "flux\\flux1-dev.safetensors", FOREIGN_TEXT_ENCODERS, FOREIGN_VAE),
            "text_encoder_name requires a family-specific host selector for profile 'flux'. "
            "Install 'clip_l.safetensors' and 't5xxl_fp16.safetensors', or other files of the same models.",
        )

    def test_a_profile_without_an_official_name_keeps_the_message(self) -> None:
        model = "qwen_image_2.1_int8_convrot.safetensors"
        for surface, profile_id in (("txt2img", "qwen_image_21"), ("img2img", "qwen_image_21_edit")):
            with self.subTest(surface=surface):
                self.assertEqual(
                    self._message(surface, profile_id, model, [], []),
                    f"text_encoder_name requires a family-specific host selector for profile '{profile_id}'.",
                )


if __name__ == "__main__":
    unittest.main()
