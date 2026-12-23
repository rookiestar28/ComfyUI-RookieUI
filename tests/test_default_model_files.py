"""A profile's default text encoder and VAE: its official files first, and never a file of another family."""

from __future__ import annotations

import unittest

from rookieui.services.model_inventory import (
    ModelInventorySnapshot,
    resolve_text_encoder_selector_context,
    resolve_vae_selector_context,
)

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
    "klein_4b_distilled": ("qwen3_4b.safetensors", "flux2-vae.safetensors"),
    "klein_4b": ("qwen3_4b.safetensors", "flux2-vae.safetensors"),
    "klein_9b_distilled": ("qwen_3_8b_fp8mixed.safetensors", "flux2-vae.safetensors"),
    "klein_9b": ("qwen_3_8b_fp8mixed.safetensors", "flux2-vae.safetensors"),
    # HiDream takes four encoders; with only one of them installed the single file is offered, as before.
    "hidream_i1_dev_fp8": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "hidream_i1_fast": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "hidream_i1_full": ("t5xxl_fp8_e4m3fn.safetensors", "ae.safetensors"),
    "longcat_image": (QWEN_VL, "ae.safetensors"),
    "qwen_image": (QWEN_VL, QWEN_VAE),
    "qwen_image_edit": (QWEN_VL, QWEN_VAE),
    "qwen_image_edit_multi_lora": (QWEN_VL, QWEN_VAE),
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


if __name__ == "__main__":
    unittest.main()
