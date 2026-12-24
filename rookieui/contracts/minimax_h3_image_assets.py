from __future__ import annotations

import ntpath

MINIMAX_H3_IMAGE_PROFILE_IDS = frozenset({"minimax_h3_image"})

# In the order a default is taken: the official template's file first.
MINIMAX_H3_IMAGE_FILES = {
    "diffusion_models": (
        "minimax_h3_image_pruned_int8_convrot.safetensors",
        "minimax_h3_image_pruned_bf16.safetensors",
        "minimax_h3_image_pruned_nvfp4.safetensors",
        "minimax_h3_image_pruned_w4a8.safetensors",
    ),
    "text_encoders": (
        "qwen3vl_32b_minimax_h3_int8_convrot.safetensors",
        "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
    ),
    "vae": ("minimax_h3_image_vae_fp16.safetensors",),
}

# Which installed files the profile offers and takes by default.
MINIMAX_H3_IMAGE_SELECTORS = {
    "diffusion_model_hints": ("minimax_h3_image",),
    "diffusion_model_priority_hints": tuple((name,) for name in MINIMAX_H3_IMAGE_FILES["diffusion_models"]),
    "official_text_encoder_names": MINIMAX_H3_IMAGE_FILES["text_encoders"][:1],
    "official_vae_names": MINIMAX_H3_IMAGE_FILES["vae"],
    "text_encoder_hints": ("qwen3vl_32b_minimax_h3",),
    "text_encoder_priority_hints": tuple((name,) for name in MINIMAX_H3_IMAGE_FILES["text_encoders"]),
    "vae_hints": ("minimax_h3_image_vae",),
    "vae_priority_hints": tuple((name,) for name in MINIMAX_H3_IMAGE_FILES["vae"]),
}

MINIMAX_H3_IMAGE_SUMMARY = "Native MiniMax H3-Image text to image, as the official template builds it."
MINIMAX_H3_IMAGE_NOTES = (
    "MiniMax-H3-Image community licence: it does not cover use in the EU, the UK, South Korea or the USA; "
    "read it before use: https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE",
    "The official template works at 16 MP and gives about 4 to 20 MP as the useful range; "
    "the default here is 2048 x 2048.",
    "The prompt is sent as typed; the official prompt enhancer is not included.",
    "Tested on ComfyUI 0.49 with minimax_h3_image_pruned_int8_convrot, qwen3vl_32b_minimax_h3_int8_convrot and "
    "minimax_h3_image_vae_fp16: 2048 x 2048 and 2720 x 1536. Other accepted files are untested.",
)

# Files of neighbouring models and tools whose names are close: never this model's, also when picked by hand.
_OTHER_ROLE_MARKS = ("minimax_h3_fl2va", "video_vae", "audio_vae", "p-h3-image", "p-image-oss", "qwen3.5", "_pe_", "upsampler")


def _basename(selector: object) -> str:
    return ntpath.basename(str(selector or "").replace("/", "\\")).lower()


def minimax_h3_image_asset_role(selector: object) -> str:
    basename = _basename(selector)
    for role, basenames in MINIMAX_H3_IMAGE_FILES.items():
        if basename in basenames:
            return role
    return ""


def can_be_minimax_h3_image_file(selector: object, role: str) -> bool:
    """A file of this role by name, or a file of the user's own that no other role claims."""
    own_role = minimax_h3_image_asset_role(selector)
    if own_role:
        return own_role == role
    return not any(mark in _basename(selector) for mark in _OTHER_ROLE_MARKS)
