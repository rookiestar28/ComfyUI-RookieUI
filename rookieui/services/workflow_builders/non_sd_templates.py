from __future__ import annotations

import sys
from collections.abc import Callable, Mapping

from rookieui.contracts.adetailer import NormalizedADetailerUnitRequest
from rookieui.contracts.controlnet import NormalizedControlNetUnit
from rookieui.contracts.family_template_manifest import (
    CURRENT_HOST_DEFERRED_PROFILE_IDS,
    build_non_sd_runtime_adapter_map,
    list_non_sd_edit_manifest_entries,
    build_non_sd_txt2img_profile_ids,
)
from rookieui.contracts.family_profile_projection import assert_runtime_adapter_bindings
from rookieui.contracts.generation import NormalizedImg2ImgRequest, NormalizedTxt2ImgRequest
from rookieui.contracts.model_family_registry import (
    get_model_family_registry_entry,
    list_model_family_registry_entries,
)
from rookieui.contracts.prompt_dsl import PromptLoraActivation
from rookieui.services.ideogram4 import IDEOGRAM4_MODE_CONTRACTS
from rookieui.services.prompt_dsl import merge_unit_lora_activations
from rookieui.services.workflow_builders.adetailer import (
    _append_decode_adetailer_and_save,
    _is_adetailer_unit_active,
    _unit_own_model_name,
)
from rookieui.services.workflow_builders.core import (
    NodeIdAllocator,
    _build_clip_loader_node,
    _build_dual_clip_loader_node,
    _build_quadruple_clip_loader_node,
    _build_sampler_node,
    _build_unet_loader_node,
    _build_vae_loader_node,
    _normalize_encoder_selector_values,
    _to_node_ref,
)
from rookieui.services.workflow_builders.image_edit_foundation import (
    _append_flux2_advanced_sampler_bundle,
    _append_flux_kv_cache_node,
    _append_flux_reference_method_branch,
    _append_flux_kontext_image_scale_node,
    _append_mirrored_reference_latent_chains,
    _append_reference_latent_chain,
    _append_reference_vae_latents,
    _append_vae_encode_node,
    _build_flux_kontext_reference_bundle,
    _build_image_edit_reference_bundle,
)
from rookieui.services.workflow_builders.output import _build_decode_and_save
from rookieui.services.workflow_builders import prompt_conditioning
from rookieui.services.workflow_builders.moss_image import build_moss_image_workflow

_ERNIE_PROMPT_ENHANCER_TEMPLATE = (
    '<s>[SYSTEM_PROMPT]你是一个专业的文生图 Prompt 增强助手。你将收到用户的简短图片描述及目标生成分辨率，'
    "请据此扩写为一段内容丰富、细节充分的视觉描述，以帮助文生图模型生成高质量的图片。仅输出增强后的描述，"
    '不要包含任何解释或前缀。[/SYSTEM_PROMPT][INST]{"prompt": "{prompt}", "width": {width}, "height": {height}}[/INST]'
)
_KREA2_PROMPT_ENHANCER_TEMPLATE = """You are an expert prompt engineer for text-to-image models. Your task is to expand the user's prompt into a highly effective image-generation prompt.

Think step by step about the request before writing the answer:
- What is the subject and mood?
- What visual styles, mediums, and lighting options would fit? Consider two or three alternatives and pick the one that best serves the caption.
- What composition, framing, and grounded details will help the text-to-image model?

Then output a single expanded prompt paragraph.

Follow these rules strictly:
1. **Faithfulness First:** Preserve all original subjects, actions, colors, and spatial relationships. Do not add new objects, props, characters, or animals unless the user clearly implies them.
2. **Practical T2I Structure:** Write a prompt that a text-to-image model can parse cleanly. Group subjects with their own attributes and actions. Use grounded phrasing for poses, interactions, and spatial layout.
3. **Style Planning Stays Internal:** Use your internal reasoning to choose style, medium, framing, and lighting. Do not emit planning tags or wrappers in the visible answer body.
4. **Text Rendering:** If the user requests visible text, quotes, labels, or typography, specify the exact text clearly and wrap requested words in quotes.
5. **Avoid Over-Specification:** Do not invent highly specific clothing, colors, materials, or scene details unless the input supports them.
6. **Structure:** Write one cohesive paragraph after the thinking block. No bullets, JSON, or markdown.
7. **Respect Existing Detail:** If the user's prompt is already detailed, lightly polish and finalize rather than heavily expanding — preserve their phrasing and direction.
8. **Respect the Human Form:** Treat depictions of people with dignity. Assume clothing covers genitals and intimate anatomy.
9. **Preserve User Medium:** When the user explicitly requests a medium (e.g. "photo of", "photograph of", "illustration of", "painting of", "sketch of", "3D render of"), honor it. Do not pivot to a different medium to avoid difficulty — match the user's stated intent.

User's Input:

{prompt}"""
_KREA2_TEXT_GENERATE_INPUT_TYPES = {
    "clip": frozenset({"CLIP"}),
    "prompt": frozenset({"STRING"}),
    "max_length": frozenset({"INT"}),
    # Core V3 exposes COMFY_DYNAMICCOMBO_V3 at runtime; the static fixture uses DYNAMICCOMBO.
    "sampling_mode": frozenset({"COMFY_DYNAMICCOMBO_V3", "DYNAMICCOMBO"}),
    "thinking": frozenset({"BOOLEAN"}),
    "use_default_template": frozenset({"BOOLEAN"}),
}
_IDEOGRAM4_CFG_OVERRIDE = 3.0
_IDEOGRAM4_CFG_OVERRIDE_START_PERCENT = 0.7
_IDEOGRAM4_CFG_OVERRIDE_END_PERCENT = 1.0
_OFFICIAL_NON_SD_TXT2IMG_PROFILES = frozenset(build_non_sd_txt2img_profile_ids())
_OFFICIAL_NON_SD_EDIT_PROFILES = frozenset(entry.id for entry in list_non_sd_edit_manifest_entries())
_NON_SD_RUNTIME_ADAPTER_BY_PROFILE = build_non_sd_runtime_adapter_map()


def is_official_non_sd_txt2img_profile(profile_id: str) -> bool:
    return str(profile_id or "").strip().lower() in _OFFICIAL_NON_SD_TXT2IMG_PROFILES


def is_official_non_sd_edit_profile(profile_id: str) -> bool:
    return str(profile_id or "").strip().lower() in _OFFICIAL_NON_SD_EDIT_PROFILES


def _append_empty_latent_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    class_type: str,
    width: int | list[object],
    height: int | list[object],
    batch_size: int,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": class_type,
        "inputs": {
            "width": width,
            "height": height,
            "batch_size": batch_size,
        },
    }
    return node_id


def _append_conditioning_zero_out_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    conditioning_id: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "ConditioningZeroOut",
        "inputs": {
            "conditioning": _to_node_ref(conditioning_id),
        },
    }
    return node_id


def _read_controlnet_unit_value(unit: NormalizedControlNetUnit, key: str) -> object:
    return getattr(unit, key, None)


def _float_or_default(
    value: object,
    default: float | None = None,
    *,
    fallback: float = 0.0,
) -> float:
    # CRITICAL: accepted numeric zero is an effective graph value; only None may activate profile defaults.
    selected = default if value is None else value
    return float(fallback if selected is None else selected)


def _append_model_patch_loader_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    patch_name: str,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "ModelPatchLoader",
        "inputs": {
            "name": patch_name,
        },
    }
    return node_id


def _append_get_image_size_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    image_source: list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "GetImageSize",
        "inputs": {
            "image": image_source,
        },
    }
    return node_id


def _append_image_scale_to_total_pixels_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    image_source: list[object],
    upscale_method: str,
    megapixels: float = 1.0,
    resolution_steps: int = 1,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "ImageScaleToTotalPixels",
        "inputs": {
            "image": image_source,
            "upscale_method": upscale_method,
            "megapixels": float(megapixels),
            "resolution_steps": int(resolution_steps),
        },
    }
    return node_id


def _normalize_z_image_canny_threshold(value: object, *, default: float) -> float:
    try:
        threshold = float(value)
    except (TypeError, ValueError):
        return default
    if threshold > 1.0:
        threshold = threshold / 100.0
    return max(0.01, min(0.99, threshold))


def _resolve_z_image_canny_thresholds(unit: NormalizedControlNetUnit) -> tuple[float, float]:
    raw_low = _read_controlnet_unit_value(unit, "threshold_a")
    raw_high = _read_controlnet_unit_value(unit, "threshold_b")
    if float(raw_low or 0.0) == 64.0 and float(raw_high or 0.0) == 64.0:
        return 0.3, 0.4
    return (
        _normalize_z_image_canny_threshold(raw_low, default=0.3),
        _normalize_z_image_canny_threshold(raw_high, default=0.4),
    )


def _append_canny_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    image_source: list[object],
    unit: NormalizedControlNetUnit,
) -> str:
    low_threshold, high_threshold = _resolve_z_image_canny_thresholds(unit)
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "Canny",
        "inputs": {
            "image": image_source,
            "low_threshold": low_threshold,
            "high_threshold": high_threshold,
        },
    }
    return node_id


def _classify_z_image_controlnet_module(unit: NormalizedControlNetUnit) -> str:
    module = str(_read_controlnet_unit_value(unit, "module") or "none").strip().lower()
    if module in {"", "none", "controlnet", "passthrough", "reference"}:
        return "controlnet"
    if "canny" in module:
        return "canny"
    if "depth" in module:
        return "depth"
    if "pose" in module:
        return "pose"
    raise ValueError(
        f"Unsupported Z-Image Turbo ControlNet module '{module}'. Supported modules: none, canny, depth, openpose."
    )


def _append_z_image_controlnet_image_adapter(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    unit: NormalizedControlNetUnit,
) -> tuple[list[object], list[object], list[object] | None]:
    image_asset = str(_read_controlnet_unit_value(unit, "image_asset") or "").strip()
    if not image_asset:
        raise ValueError("Z-Image Turbo ControlNet requires controlnet_units[0].image_asset.")
    image_id = allocator.next()
    workflow[image_id] = {
        "class_type": "RookieUILoadAssetImage",
        "inputs": {
            "asset_handle": image_asset,
        },
    }
    image_ref = [image_id, 0]

    mask_ref: list[object] | None = None
    mask_asset = str(_read_controlnet_unit_value(unit, "mask_asset") or "").strip()
    use_mask = bool(_read_controlnet_unit_value(unit, "use_mask"))
    if use_mask and mask_asset:
        mask_id = allocator.next()
        workflow[mask_id] = {
            "class_type": "RookieUILoadAssetMask",
            "inputs": {
                "asset_handle": mask_asset,
                "channel": "red",
                "invert": False,
                "blur_radius": 0,
            },
        }
        mask_ref = [mask_id, 0]

    module = _classify_z_image_controlnet_module(unit)
    preprocessed_control_map = bool(_read_controlnet_unit_value(unit, "preprocessed_control_map"))
    if module == "canny":
        scale_id = _append_image_scale_to_total_pixels_node(
            workflow,
            allocator=allocator,
            image_source=image_ref,
            upscale_method="nearest-exact",
        )
        canny_id = _append_canny_node(
            workflow,
            allocator=allocator,
            image_source=[scale_id, 0],
            unit=unit,
        )
        canny_ref = [canny_id, 0]
        return canny_ref, canny_ref, mask_ref
    if module in {"depth", "pose"}:
        if not preprocessed_control_map:
            # CRITICAL: current official Z-Image artifacts do not provide automatic Depth/Pose preprocessing.
            raise ValueError(
                f"Z-Image Turbo '{module}' requires an already-preprocessed control map; "
                "set preprocessed_control_map=true after uploading the prepared map, or use built-in canny."
            )
        return image_ref, image_ref, mask_ref
    return image_ref, image_ref, mask_ref


def _append_z_image_controlnet_model_patch_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    vae_source: list[object],
    control_image_source: list[object],
    mask_source: list[object] | None,
    unit: NormalizedControlNetUnit,
    patch_id: str | None = None,
) -> list[object]:
    patch_name = str(_read_controlnet_unit_value(unit, "model") or "").strip()
    if not patch_name:
        raise ValueError("Z-Image Turbo ControlNet requires a model-patch selector.")
    if patch_id is None:
        patch_id = _append_model_patch_loader_node(
            workflow,
            allocator=allocator,
            patch_name=patch_name,
        )
    node_id = allocator.next()
    inputs: dict[str, object] = {
        "model": model_source,
        "model_patch": [patch_id, 0],
        "vae": vae_source,
        "image": control_image_source,
        "strength": _float_or_default(_read_controlnet_unit_value(unit, "weight"), 1.0),
    }
    if mask_source is not None:
        inputs["mask"] = mask_source
    workflow[node_id] = {
        "class_type": "QwenImageDiffsynthControlnet",
        "inputs": inputs,
    }
    return [node_id, 0]


def _append_random_noise_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    noise_seed: int,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "RandomNoise",
        "inputs": {
            "noise_seed": noise_seed,
        },
    }
    return node_id


def _append_ksampler_select_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    sampler_name: str,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "KSamplerSelect",
        "inputs": {
            "sampler_name": sampler_name,
        },
    }
    return node_id


def _append_cfg_guider_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    cfg_scale: float,
    model_source: list[object],
    positive_id: str | list[object],
    negative_id: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "CFGGuider",
        "inputs": {
            "cfg": cfg_scale,
            "model": model_source,
            "positive": _to_node_ref(positive_id),
            "negative": _to_node_ref(negative_id),
        },
    }
    return node_id


def _append_basic_guider_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    conditioning_id: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "BasicGuider",
        "inputs": {
            "model": model_source,
            "conditioning": _to_node_ref(conditioning_id),
        },
    }
    return node_id


def _append_basic_scheduler_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    scheduler_name: str,
    steps: int,
    model_source: list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "BasicScheduler",
        "inputs": {
            "scheduler": scheduler_name,
            "steps": steps,
            "denoise": 1,
            "model": model_source,
        },
    }
    return node_id


def _append_flux2_scheduler_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    steps: int,
    width: int,
    height: int,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "Flux2Scheduler",
        "inputs": {
            "steps": steps,
            "width": width,
            "height": height,
        },
    }
    return node_id


def _append_ideogram4_scheduler_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    steps: int,
    width: int,
    height: int,
    mu: float,
    std: float,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "Ideogram4Scheduler",
        "inputs": {
            "steps": steps,
            "width": width,
            "height": height,
            "mu": mu,
            "std": std,
        },
    }
    return node_id


def _append_sampler_custom_advanced_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    noise_id: str | list[object],
    guider_id: str | list[object],
    sampler_id: str | list[object],
    sigmas_id: str | list[object],
    latent_id: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "SamplerCustomAdvanced",
        "inputs": {
            "noise": _to_node_ref(noise_id),
            "guider": _to_node_ref(guider_id),
            "sampler": _to_node_ref(sampler_id),
            "sigmas": _to_node_ref(sigmas_id),
            "latent_image": _to_node_ref(latent_id),
        },
    }
    return node_id


def _append_cfg_override_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    cfg: float,
    start_percent: float,
    end_percent: float,
) -> list[object]:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "CFGOverride",
        "inputs": {
            "model": model_source,
            "cfg": cfg,
            "start_percent": start_percent,
            "end_percent": end_percent,
        },
    }
    return [node_id, 0]


def _append_dual_model_guider_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    positive_id: str | list[object],
    negative_model_source: list[object],
    negative_id: str | list[object],
    cfg_scale: float,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "DualModelGuider",
        "inputs": {
            "model": model_source,
            "positive": _to_node_ref(positive_id),
            "model_negative": negative_model_source,
            "negative": _to_node_ref(negative_id),
            "cfg": cfg_scale,
        },
    }
    return node_id


def _append_model_sampling_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    class_type: str,
    model_source: list[object],
    shift: float,
) -> list[object]:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": class_type,
        "inputs": {
            "shift": shift,
            "model": model_source,
        },
    }
    return [node_id, 0]


def _append_t5_tokenizer_options_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    clip_source: list[object],
) -> list[object]:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "T5TokenizerOptions",
        "inputs": {
            "min_padding": 0,
            "min_length": 0,
            "clip": clip_source,
        },
    }
    return [node_id, 0]


def _append_flux_guidance_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    conditioning_id: str | list[object],
    guidance: float,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "FluxGuidance",
        "inputs": {
            "guidance": guidance,
            "conditioning": _to_node_ref(conditioning_id),
        },
    }
    return node_id


def _append_cfg_norm_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    strength: float = 1.0,
) -> list[object]:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "CFGNorm",
        "inputs": {
            "strength": strength,
            "model": model_source,
        },
    }
    return [node_id, 0]


def _append_lora_loader_model_only_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    lora_name: str,
    strength_model: float = 1.0,
) -> list[object]:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "LoraLoaderModelOnly",
        "inputs": {
            "lora_name": lora_name,
            "strength_model": strength_model,
            "model": model_source,
        },
    }
    return [node_id, 0]


def _append_model_only_lora_chain(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
    template_lora_name: str = "",
    template_lora_strength: float = 1.0,
    template_lora_names: list[str] | tuple[str, ...] | None = None,
    inline_lora_activations: list[PromptLoraActivation] | None = None,
) -> list[object]:
    chained_model_source = model_source
    effective_template_lora_names = [
        str(candidate or "").strip()
        for candidate in (
            template_lora_names
            if template_lora_names is not None
            else ([template_lora_name] if template_lora_name else [])
        )
        if str(candidate or "").strip()
    ]
    # CRITICAL: do not synthesize official template LoRA names here; ComfyUI Load LoRA raises on missing files.
    for effective_lora_name in effective_template_lora_names:
        chained_model_source = _append_lora_loader_model_only_node(
            workflow,
            allocator=allocator,
            model_source=chained_model_source,
            lora_name=effective_lora_name,
            strength_model=template_lora_strength,
        )
    for activation in inline_lora_activations or []:
        chained_model_source = _append_lora_loader_model_only_node(
            workflow,
            allocator=allocator,
            model_source=chained_model_source,
            lora_name=activation.name,
            strength_model=activation.strength_model,
        )
    return chained_model_source


def _resolve_template_owned_lora_chain_names(template_lora_name: str, *, chain_mode: str) -> tuple[str, ...]:
    effective_template_lora_name = str(template_lora_name or "").strip()
    normalized_chain_mode = str(chain_mode or "").strip().lower() or "none"
    if not effective_template_lora_name:
        return ()
    if normalized_chain_mode == "single":
        return (effective_template_lora_name,)
    if normalized_chain_mode == "triple":
        return (effective_template_lora_name, effective_template_lora_name, effective_template_lora_name)
    if normalized_chain_mode == "none":
        return ()
    raise ValueError(f"Unsupported template-owned LoRA chain mode: {chain_mode}")


def _build_qwen_family_conditioning_nodes(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    request: NormalizedImg2ImgRequest,
    profile_entry: object,
    clip_source: list[object],
    vae_source: list[object],
    reference_image_node_ids: tuple[str, ...],
    main_image_node_id: str,
) -> tuple[str | list[object], str | list[object]]:
    encoder_family = str(getattr(profile_entry, "encoder_family", "") or "").strip().lower()
    if encoder_family == "qwen_image_edit_2511":
        positive_id = _append_qwen_image_edit_plus_encode_node(
            workflow,
            allocator=allocator,
            prompt_text=request.prompt,
            clip_source=clip_source,
            vae_source=vae_source,
            image_ids=reference_image_node_ids,
        )
        negative_id = _append_qwen_image_edit_plus_encode_node(
            workflow,
            allocator=allocator,
            prompt_text=request.negative_prompt,
            clip_source=clip_source,
            vae_source=vae_source,
            image_ids=reference_image_node_ids,
        )
        return (
            _append_flux_reference_method_branch(
                workflow,
                allocator=allocator,
                conditioning_source=positive_id,
                reference_method="index_timestep_zero",
            ),
            _append_flux_reference_method_branch(
                workflow,
                allocator=allocator,
                conditioning_source=negative_id,
                reference_method="index_timestep_zero",
            ),
        )
    if encoder_family == "qwen_image_edit_plus":
        positive_id = _append_qwen_image_edit_plus_encode_node(
            workflow,
            allocator=allocator,
            prompt_text=request.prompt,
            clip_source=clip_source,
            vae_source=vae_source,
            image_ids=reference_image_node_ids,
        )
        negative_id = _append_qwen_image_edit_plus_encode_node(
            workflow,
            allocator=allocator,
            prompt_text=request.negative_prompt,
            clip_source=clip_source,
            vae_source=vae_source,
            image_ids=reference_image_node_ids,
        )
        return positive_id, negative_id
    if encoder_family == "qwen_image_edit":
        positive_id = _append_qwen_image_edit_encode_node(
            workflow,
            allocator=allocator,
            prompt_text=request.prompt,
            clip_source=clip_source,
            vae_source=vae_source,
            image_id=main_image_node_id,
        )
        negative_id = _append_qwen_image_edit_encode_node(
            workflow,
            allocator=allocator,
            prompt_text=request.negative_prompt,
            clip_source=clip_source,
            vae_source=vae_source,
            image_id=main_image_node_id,
        )
        return positive_id, negative_id
    raise ValueError(f"Unsupported Qwen-family image-edit encoder family: {getattr(profile_entry, 'encoder_family', '')}")


def _append_string_replace_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    string_value: str | list[object],
    find_value: str,
    replace_value: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "StringReplace",
        "inputs": {
            "string": string_value,
            "find": find_value,
            "replace": replace_value,
        },
    }
    return node_id


def _append_primitive_string_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    value: str,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "PrimitiveStringMultiline",
        "inputs": {
            "value": value,
        },
    }
    return node_id


def _append_primitive_boolean_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    value: bool,
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "PrimitiveBoolean",
        "inputs": {
            "value": value,
        },
    }
    return node_id


def _append_text_generate_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    prompt_id: str | list[object],
    clip_source: list[object],
    max_length: int = 2048,
    temperature: float = 0.6,
    top_p: float = 0.8,
    thinking: bool = False,
) -> str:
    node_id = allocator.next()
    node: dict[str, object] = {
        "class_type": "TextGenerate",
        "inputs": {
            "prompt": _to_node_ref(prompt_id),
            "max_length": max_length,
            "sampling_mode": "on",
            "sampling_mode.temperature": temperature,
            "sampling_mode.top_k": 64,
            "sampling_mode.top_p": top_p,
            "sampling_mode.min_p": 0.05,
            "sampling_mode.repetition_penalty": 1.05,
            "sampling_mode.seed": 0,
            "sampling_mode.presence_penalty": 0,
            "thinking": thinking,
            "use_default_template": True,
            "clip": clip_source,
        },
    }
    # CRITICAL: "TextGenerate" stays the literal above and the fallback; the class is switched only
    # here. Hosts before Core 0.44 have no TextGenerateV2, and the Core 0.34 graph contract scans
    # class_type literals, so replacing the literal breaks both.
    node["class_type"] = _resolve_text_generate_class()
    workflow[node_id] = node
    return node_id


def _normalize_host_input_type(raw_type: object) -> str:
    value = getattr(raw_type, "value", raw_type)
    return str(value).strip().upper()


def _has_compatible_text_generate_inputs(node_class: object) -> bool:
    input_types = getattr(node_class, "INPUT_TYPES", None)
    if not callable(input_types):
        return False
    try:
        schema = input_types()
    except Exception:
        # IMPORTANT: a raising host schema is incompatible; do not expose host implementation
        # details or local paths through generation errors.
        return False
    available: dict[str, object] = {}
    if isinstance(schema, Mapping):
        for group_name in ("required", "optional"):
            group = schema.get(group_name)
            if isinstance(group, Mapping):
                available.update(group)
    for input_name, expected_types in _KREA2_TEXT_GENERATE_INPUT_TYPES.items():
        descriptor = available.get(input_name)
        if not isinstance(descriptor, (list, tuple)) or not descriptor:
            return False
        if _normalize_host_input_type(descriptor[0]) not in expected_types:
            return False
    return True


def _resolve_text_generate_class() -> str:
    # CRITICAL: inspect an already-loaded host module only; importing nodes here breaks standalone/CI translation.
    mappings = getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", None)
    if isinstance(mappings, Mapping) and _has_compatible_text_generate_inputs(mappings.get("TextGenerateV2")):
        return "TextGenerateV2"
    return "TextGenerate"


def _validate_krea2_text_generate_contract() -> None:
    # CRITICAL: inspect an already-loaded host module only; importing nodes here breaks standalone/CI translation.
    host_nodes = sys.modules.get("nodes")
    if host_nodes is None:
        return
    mappings = getattr(host_nodes, "NODE_CLASS_MAPPINGS", None)
    node_class = mappings.get(_resolve_text_generate_class()) if isinstance(mappings, Mapping) else None
    if not _has_compatible_text_generate_inputs(node_class):
        raise ValueError(
            "Krea-2 prompt enhancement requires compatible host TextGenerate inputs: "
            "clip, prompt, max_length, sampling_mode, thinking, use_default_template."
        )


def _append_switch_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    switch_id: str | list[object],
    on_false: str | list[object],
    on_true: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "ComfySwitchNode",
        "inputs": {
            "switch": _to_node_ref(switch_id),
            "on_false": _to_node_ref(on_false),
            "on_true": _to_node_ref(on_true),
        },
    }
    return node_id


def _append_qwen_image_edit_encode_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    prompt_text: str,
    clip_source: list[object],
    vae_source: list[object],
    image_id: str | list[object],
) -> str:
    node_id = allocator.next()
    workflow[node_id] = {
        "class_type": "TextEncodeQwenImageEdit",
        "inputs": {
            "prompt": prompt_text,
            "clip": clip_source,
            "vae": vae_source,
            "image": _to_node_ref(image_id),
        },
    }
    return node_id


def _append_qwen_image_edit_plus_encode_node(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    prompt_text: str,
    clip_source: list[object],
    vae_source: list[object],
    image_ids: tuple[str, ...],
) -> str:
    if len(image_ids) > 3:
        raise ValueError("TextEncodeQwenImageEditPlus supports at most 3 direct reference images.")
    node_id = allocator.next()
    inputs: dict[str, object] = {
        "prompt": prompt_text,
        "clip": clip_source,
        "vae": vae_source,
    }
    for image_index, image_id in enumerate(image_ids, start=1):
        inputs[f"image{image_index}"] = _to_node_ref(image_id)
    workflow[node_id] = {
        "class_type": "TextEncodeQwenImageEditPlus",
        "inputs": inputs,
    }
    return node_id


def _build_single_clip_source(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    clip_name: str,
    clip_type: str,
) -> list[object]:
    loader_id = allocator.next()
    workflow[loader_id] = _build_clip_loader_node(clip_name, clip_type=clip_type)
    return [loader_id, 0]


def _build_flux_dual_clip_source(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    clip_name_1: str,
    clip_name_2: str,
) -> list[object]:
    loader_id = allocator.next()
    workflow[loader_id] = _build_dual_clip_loader_node(
        clip_name_1=clip_name_1,
        clip_name_2=clip_name_2,
        clip_type="flux",
    )
    return [loader_id, 0]


def _build_hidream_quad_clip_source(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    clip_names: list[str],
) -> list[object]:
    loader_id = allocator.next()
    workflow[loader_id] = _build_quadruple_clip_loader_node(
        clip_name_1=clip_names[0],
        clip_name_2=clip_names[1],
        clip_name_3=clip_names[2],
        clip_name_4=clip_names[3],
    )
    return [loader_id, 0]


def _build_basic_positive_negative(
    workflow: dict[str, object],
    *,
    allocator: NodeIdAllocator,
    clip_source: list[object],
    request: NormalizedTxt2ImgRequest,
    negative_mode: str,
) -> tuple[str, str]:
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        text=request.prompt,
        prompt_encoder="sd15",
    )
    if negative_mode == "zero_out":
        negative_id = _append_conditioning_zero_out_node(
            workflow,
            allocator=allocator,
            conditioning_id=positive_id,
        )
    else:
        negative_id = prompt_conditioning._append_prompt_encode_node(
            workflow,
            allocator=allocator,
            clip_source=clip_source,
            text=request.negative_prompt,
            prompt_encoder="sd15",
        )
    return positive_id, negative_id


def _build_anima_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="stable_diffusion",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="encode",
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptyLatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_flux_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    encoder_values = _normalize_encoder_selector_values(request.text_encoder_name)
    if len(encoder_values) != 2:
        raise ValueError("Flux official template requires two ordered text encoders.")
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        template_lora_name=request.template_lora_name,
        template_lora_strength=request.template_lora_strength,
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_flux_dual_clip_source(
        workflow,
        allocator=allocator,
        clip_name_1=encoder_values[0],
        clip_name_2=encoder_values[1],
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="zero_out",
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptySD3LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_hidream_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    encoder_values = _normalize_encoder_selector_values(request.text_encoder_name)
    if len(encoder_values) != 4:
        raise ValueError("HiDream official template requires four ordered text encoders.")
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    base_model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_hidream_quad_clip_source(workflow, allocator=allocator, clip_names=encoder_values)
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    model_source = _append_model_sampling_node(
        workflow,
        allocator=allocator,
        class_type="ModelSamplingSD3",
        model_source=base_model_source,
        shift=_float_or_default(request.shift),
    )
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="encode",
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptySD3LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_chroma_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    base_model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="chroma",
    )
    tokenizer_source = _append_t5_tokenizer_options_node(workflow, allocator=allocator, clip_source=clip_source)
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    model_source = _append_model_sampling_node(
        workflow,
        allocator=allocator,
        class_type="ModelSamplingAuraFlow",
        model_source=base_model_source,
        shift=_float_or_default(request.shift),
    )
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=tokenizer_source,
        request=request,
        negative_mode="encode",
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptySD3LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    noise_id = _append_random_noise_node(workflow, allocator=allocator, noise_seed=request.execution_seed)
    guider_id = _append_cfg_guider_node(
        workflow,
        allocator=allocator,
        cfg_scale=request.cfg_scale,
        model_source=model_source,
        positive_id=positive_id,
        negative_id=negative_id,
    )
    sampler_select_id = _append_ksampler_select_node(
        workflow,
        allocator=allocator,
        sampler_name=request.sampler_name,
    )
    scheduler_id = _append_basic_scheduler_node(
        workflow,
        allocator=allocator,
        scheduler_name=request.scheduler_name,
        steps=request.steps,
        model_source=model_source,
    )
    sampler_id = _append_sampler_custom_advanced_node(
        workflow,
        allocator=allocator,
        noise_id=noise_id,
        guider_id=guider_id,
        sampler_id=sampler_select_id,
        sigmas_id=scheduler_id,
        latent_id=latent_id,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_klein_workflow(request: NormalizedTxt2ImgRequest, *, distilled: bool) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="flux2",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="zero_out" if distilled else "encode",
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptyFlux2LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    noise_id = _append_random_noise_node(workflow, allocator=allocator, noise_seed=request.execution_seed)
    guider_id = _append_cfg_guider_node(
        workflow,
        allocator=allocator,
        cfg_scale=request.cfg_scale,
        model_source=model_source,
        positive_id=positive_id,
        negative_id=negative_id,
    )
    sampler_select_id = _append_ksampler_select_node(
        workflow,
        allocator=allocator,
        sampler_name=request.sampler_name,
    )
    scheduler_id = _append_flux2_scheduler_node(
        workflow,
        allocator=allocator,
        steps=request.steps,
        width=request.width,
        height=request.height,
    )
    sampler_id = _append_sampler_custom_advanced_node(
        workflow,
        allocator=allocator,
        noise_id=noise_id,
        guider_id=guider_id,
        sampler_id=sampler_select_id,
        sigmas_id=scheduler_id,
        latent_id=latent_id,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_flux2_dev_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    profile_entry = get_model_family_registry_entry(request.profile)
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        template_lora_name=request.template_lora_name,
        template_lora_strength=request.template_lora_strength,
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="flux2",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        text=request.prompt,
        prompt_encoder="sd15",
    )
    positive_id = _append_flux_guidance_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
        guidance=_float_or_default(request.flux_guidance, profile_entry.default_flux_guidance),
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptyFlux2LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    noise_id = _append_random_noise_node(workflow, allocator=allocator, noise_seed=request.execution_seed)
    guider_id = _append_basic_guider_node(
        workflow,
        allocator=allocator,
        model_source=model_source,
        conditioning_id=positive_id,
    )
    sampler_select_id = _append_ksampler_select_node(
        workflow,
        allocator=allocator,
        sampler_name=request.sampler_name,
    )
    scheduler_id = _append_flux2_scheduler_node(
        workflow,
        allocator=allocator,
        steps=request.steps,
        width=request.width,
        height=request.height,
    )
    sampler_id = _append_sampler_custom_advanced_node(
        workflow,
        allocator=allocator,
        noise_id=noise_id,
        guider_id=guider_id,
        sampler_id=sampler_select_id,
        sigmas_id=scheduler_id,
        latent_id=latent_id,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_ideogram4_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    main_unet_id = allocator.next()
    workflow[main_unet_id] = _build_unet_loader_node(request.checkpoint_name)
    unconditional_unet_id = allocator.next()
    # CRITICAL: use the exact inventory-relative selector resolved before translation;
    # replacing it with a basename breaks ComfyUI hosts that group models in subdirectories.
    workflow[unconditional_unet_id] = _build_unet_loader_node(request.ideogram_unconditional_model_name)
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="ideogram4",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        text=request.prompt,
        prompt_encoder="sd15",
    )
    negative_id = _append_conditioning_zero_out_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptyFlux2LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    noise_id = _append_random_noise_node(workflow, allocator=allocator, noise_seed=request.execution_seed)
    sampler_select_id = _append_ksampler_select_node(
        workflow,
        allocator=allocator,
        sampler_name=request.sampler_name,
    )
    mode_contract = IDEOGRAM4_MODE_CONTRACTS[request.ideogram_mode]
    scheduler_id = _append_ideogram4_scheduler_node(
        workflow,
        allocator=allocator,
        steps=request.steps,
        width=request.width,
        height=request.height,
        mu=mode_contract.mu,
        std=mode_contract.std,
    )
    guided_model_source = _append_cfg_override_node(
        workflow,
        allocator=allocator,
        model_source=[main_unet_id, 0],
        cfg=_IDEOGRAM4_CFG_OVERRIDE,
        start_percent=_IDEOGRAM4_CFG_OVERRIDE_START_PERCENT,
        end_percent=_IDEOGRAM4_CFG_OVERRIDE_END_PERCENT,
    )
    guider_id = _append_dual_model_guider_node(
        workflow,
        allocator=allocator,
        model_source=guided_model_source,
        positive_id=positive_id,
        negative_model_source=[unconditional_unet_id, 0],
        negative_id=negative_id,
        cfg_scale=request.cfg_scale,
    )
    sampler_id = _append_sampler_custom_advanced_node(
        workflow,
        allocator=allocator,
        noise_id=noise_id,
        guider_id=guider_id,
        sampler_id=sampler_select_id,
        sigmas_id=scheduler_id,
        latent_id=latent_id,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_krea2_turbo_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        template_lora_name=request.template_lora_name,
        template_lora_strength=request.template_lora_strength,
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="krea2",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    if request.prompt_enhancement_enabled:
        _validate_krea2_text_generate_contract()
        prompt_text_id = _append_primitive_string_node(
            workflow,
            allocator=allocator,
            value=request.prompt,
        )
        prompt_payload_id = _append_string_replace_node(
            workflow,
            allocator=allocator,
            string_value=_KREA2_PROMPT_ENHANCER_TEMPLATE,
            find_value="{prompt}",
            replace_value=[prompt_text_id, 0],
        )
        generated_prompt_id = _append_text_generate_node(
            workflow,
            allocator=allocator,
            prompt_id=prompt_payload_id,
            clip_source=clip_source,
            max_length=512,
            temperature=0.7,
            top_p=0.95,
            thinking=False,
        )
        prompt_toggle_id = _append_primitive_boolean_node(
            workflow,
            allocator=allocator,
            value=True,
        )
        selected_prompt_id = _append_switch_node(
            workflow,
            allocator=allocator,
            switch_id=prompt_toggle_id,
            on_false=prompt_text_id,
            on_true=generated_prompt_id,
        )
        positive_id = prompt_conditioning._append_prompt_encode_node(
            workflow,
            allocator=allocator,
            clip_source=clip_source,
            text=[selected_prompt_id, 0],
            prompt_encoder="sd15",
        )
        negative_id = _append_conditioning_zero_out_node(
            workflow,
            allocator=allocator,
            conditioning_id=positive_id,
        )
    else:
        positive_id, negative_id = _build_basic_positive_negative(
            workflow,
            allocator=allocator,
            clip_source=clip_source,
            request=request,
            negative_mode="zero_out",
        )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptyLatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_qwen_image_21_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    # CRITICAL: Core 0.34 lacks this V3 node; never queue a 2.1 graph onto a loaded
    # older host or quietly route it through the SDXL fallback builder.
    host_nodes = sys.modules.get("nodes")
    mappings = getattr(host_nodes, "NODE_CLASS_MAPPINGS", None)
    if isinstance(mappings, Mapping) and "TextEncodeQwenImage21" not in mappings:
        raise ValueError("Qwen Image 2.1 requires host node TextEncodeQwenImage21 (ComfyUI Core 0.37 candidate).")
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    clip_source = _build_single_clip_source(
        workflow, allocator=allocator, clip_name=request.text_encoder_name, clip_type="qwen_image"
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    encode_id = allocator.next()
    workflow[encode_id] = {
        "class_type": "TextEncodeQwenImage21",
        "inputs": {
            "clip": clip_source,
            "prompt": request.prompt,
            "negative_prompt": request.negative_prompt,
            "resolution": 1024,
        },
    }
    latent_id = _append_empty_latent_node(
        workflow, allocator=allocator, class_type="EmptyLatentImage",
        width=request.width, height=request.height, batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow, node_id=sampler_id, positive_id=[encode_id, 0], negative_id=[encode_id, 1],
        latent_id=latent_id, request=request, denoise=1.0, model_source=[unet_id, 0],
    )
    _build_decode_and_save(
        workflow, sampler_id=sampler_id, decode_id=allocator.next(), save_id=allocator.next(),
        vae_source=[vae_id, 0], request=request,
    )
    return workflow


def _build_qwen_image_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        template_lora_name=request.template_lora_name,
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="qwen_image",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    model_source = _append_model_sampling_node(
        workflow,
        allocator=allocator,
        class_type="ModelSamplingAuraFlow",
        model_source=model_source,
        shift=_float_or_default(request.shift),
    )
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="zero_out",
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptySD3LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_z_image_workflow(request: NormalizedTxt2ImgRequest, *, turbo: bool) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    enabled_controlnet_units = [unit for unit in request.controlnet_units if unit.enabled]
    control_image_size_source: list[object] | None = None
    if enabled_controlnet_units and not turbo:
        raise ValueError("Z-Image ControlNet is currently supported only for z_image_turbo.")
    if len(enabled_controlnet_units) > 1:
        raise ValueError("Z-Image Turbo ControlNet currently supports exactly one enabled unit.")
    unit = enabled_controlnet_units[0] if enabled_controlnet_units else None
    # Hires and ADetailer come this way only beside a ControlNet unit; alone they keep their own workflow.
    hires = unit is not None and request.hires_enabled
    detail = unit is not None and request.adetailer.enabled and any(
        _is_adetailer_unit_active(entry) for entry in request.adetailer.units
    )
    hr_option = str(_read_controlnet_unit_value(unit, "hr_option") or "both").strip().lower() if unit else "both"
    first_patched = unit is not None and not (hires and hr_option == "high_res_only")
    second_patched = hires and hr_option in {"both", "high_res_only"}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    plain_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="lumina2",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    patched_source: list[object] | None = None
    patch_loader_id = ""
    mask_ref: list[object] | None = None
    if unit is not None:
        control_image_ref, control_image_size_source, mask_ref = _append_z_image_controlnet_image_adapter(
            workflow,
            allocator=allocator,
            unit=unit,
        )
        patched_source = _append_z_image_controlnet_model_patch_node(
            workflow,
            allocator=allocator,
            model_source=plain_source,
            vae_source=[vae_id, 0],
            control_image_source=control_image_ref,
            mask_source=mask_ref,
            unit=unit,
        )
        # The patch file is loaded once: a detail pass that repeats the unit reuses this loader.
        patch_loader_id = str(workflow[str(patched_source[0])]["inputs"]["model_patch"][0])

    def with_shift(source: list[object]) -> list[object]:
        return _append_model_sampling_node(
            workflow,
            allocator=allocator,
            class_type="ModelSamplingAuraFlow",
            model_source=source,
            shift=_float_or_default(request.shift),
        )

    # Each branch has its own shift node, and only a branch that a pass uses is added.
    # IMPORTANT: keep the patched branch first; a graph with ControlNet alone or without it must not change.
    patched_model = with_shift(patched_source) if patched_source is not None else None
    plain_is_used = unit is None or not first_patched or (hires and not second_patched) or detail
    plain_model = with_shift(plain_source) if plain_is_used else None
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="zero_out" if turbo else "encode",
    )
    latent_width: int | list[object] = request.width
    latent_height: int | list[object] = request.height
    if control_image_size_source is not None:
        size_id = _append_get_image_size_node(
            workflow,
            allocator=allocator,
            image_source=control_image_size_source,
        )
        latent_width = [size_id, 0]
        latent_height = [size_id, 1]
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptySD3LatentImage",
        width=latent_width,
        height=latent_height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=patched_model if first_patched else plain_model,
    )
    if hires:
        upscale_id = allocator.next()
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        # The host encodes the control map again at this size, so one patched model serves both passes.
        sampler_id = allocator.next()
        _build_sampler_node(
            workflow,
            node_id=sampler_id,
            positive_id=positive_id,
            negative_id=negative_id,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=patched_model if second_patched else plain_model,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
    decode_id = allocator.next()
    save_id = allocator.next()
    if not detail:
        _build_decode_and_save(
            workflow,
            sampler_id=sampler_id,
            decode_id=decode_id,
            save_id=save_id,
            vae_source=[vae_id, 0],
            request=request,
        )
        return workflow

    def model_for_unit(detail_unit: NormalizedADetailerUnitRequest, image_ref: list[object]) -> list[object]:
        unit_source = plain_source
        own_model = _unit_own_model_name(detail_unit)
        if own_model:
            # The unit's own model takes only the unit's LoRAs.
            own_loader_id = allocator.next()
            workflow[own_loader_id] = _build_unet_loader_node(own_model)
            unit_source = _append_model_only_lora_chain(
                workflow,
                allocator=allocator,
                model_source=[own_loader_id, 0],
                inline_lora_activations=detail_unit.lora_activations,
            )
        elif detail_unit.lora_activations:
            # From the loader, not on top of the page's LoRAs, or a file that both name loads twice.
            unit_source = _append_model_only_lora_chain(
                workflow,
                allocator=allocator,
                model_source=[unet_id, 0],
                inline_lora_activations=merge_unit_lora_activations(
                    list(request.lora_activations), detail_unit.lora_activations
                ),
            )
        if str(detail_unit.controlnet.mode or "none").strip().lower() != "passthrough":
            return with_shift(unit_source) if own_model or detail_unit.lora_activations else plain_model
        # The support check lets a repeat through with a Canny primary unit only. The map is made from the picture
        # being refined, at its own size; weight and mask are the primary unit's.
        canny_id = _append_canny_node(workflow, allocator=allocator, image_source=image_ref, unit=unit)
        source = _append_z_image_controlnet_model_patch_node(
            workflow,
            allocator=allocator,
            model_source=unit_source,
            vae_source=[vae_id, 0],
            control_image_source=[canny_id, 0],
            mask_source=mask_ref,
            unit=unit,
            patch_id=patch_loader_id,
        )
        return with_shift(source)

    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=plain_model,
        clip_source=clip_source,
        vae_source=[vae_id, 0],
        width=request.width,
        height=request.height,
        model_for_unit=model_for_unit,
    )
    return workflow


def _build_longcat_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    base_model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="longcat_image",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    positive_id, negative_id = _build_basic_positive_negative(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        request=request,
        negative_mode="encode",
    )
    guided_positive_id = _append_flux_guidance_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
        guidance=_float_or_default(request.flux_guidance),
    )
    guided_negative_id = _append_flux_guidance_node(
        workflow,
        allocator=allocator,
        conditioning_id=negative_id,
        guidance=_float_or_default(request.flux_guidance),
    )
    model_source = _append_cfg_norm_node(
        workflow,
        allocator=allocator,
        model_source=base_model_source,
    )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptySD3LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=guided_positive_id,
        negative_id=guided_negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_ernie_workflow(request: NormalizedTxt2ImgRequest, *, turbo: bool) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    if not request.aux_text_encoder_name:
        raise ValueError(f"Profile '{request.profile}' requires an auxiliary prompt-enhancer text encoder.")
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    main_clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="flux2",
    )
    prompt_enhancer_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.aux_text_encoder_name,
        clip_type="flux2",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    prompt_text_id = _append_primitive_string_node(workflow, allocator=allocator, value=request.prompt)
    prompt_template_id = _append_string_replace_node(
        workflow,
        allocator=allocator,
        string_value=_ERNIE_PROMPT_ENHANCER_TEMPLATE,
        find_value="{prompt}",
        replace_value=[prompt_text_id, 0],
    )
    width_replace_id = _append_string_replace_node(
        workflow,
        allocator=allocator,
        string_value=[prompt_template_id, 0],
        find_value="{width}",
        replace_value=str(request.width),
    )
    prompt_payload_id = _append_string_replace_node(
        workflow,
        allocator=allocator,
        string_value=[width_replace_id, 0],
        find_value="{height}",
        replace_value=str(request.height),
    )
    generated_prompt_id = _append_text_generate_node(
        workflow,
        allocator=allocator,
        prompt_id=prompt_payload_id,
        clip_source=prompt_enhancer_source,
    )
    prompt_toggle_id = _append_primitive_boolean_node(
        workflow,
        allocator=allocator,
        value=request.prompt_enhancement_enabled,
    )
    selected_prompt_id = _append_switch_node(
        workflow,
        allocator=allocator,
        switch_id=prompt_toggle_id,
        on_false=prompt_text_id,
        on_true=generated_prompt_id,
    )
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=main_clip_source,
        text=[selected_prompt_id, 0],
        prompt_encoder="sd15",
    )
    if turbo:
        negative_id = _append_conditioning_zero_out_node(
            workflow,
            allocator=allocator,
            conditioning_id=positive_id,
        )
    else:
        negative_id = prompt_conditioning._append_prompt_encode_node(
            workflow,
            allocator=allocator,
            clip_source=main_clip_source,
            text=request.negative_prompt,
            prompt_encoder="sd15",
        )
    latent_id = _append_empty_latent_node(
        workflow,
        allocator=allocator,
        class_type="EmptyFlux2LatentImage",
        width=request.width,
        height=request.height,
        batch_size=request.batch_size,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_z_image_workflow_for_profile(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    return _build_z_image_workflow(request, turbo=str(request.profile or "").strip().lower() == "z_image_turbo")


def _build_ernie_workflow_for_profile(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    return _build_ernie_workflow(
        request,
        turbo=str(request.profile or "").strip().lower() == "ernie_image_turbo",
    )


def _build_minimax_h3_image_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    # CRITICAL: an older host has no such node; refuse rather than queue a graph it cannot run.
    host_nodes = sys.modules.get("nodes")
    mappings = getattr(host_nodes, "NODE_CLASS_MAPPINGS", None)
    if isinstance(mappings, Mapping) and "MiniMaxH3ImageConditioning" not in mappings:
        raise ValueError("MiniMax H3-Image requires host node MiniMaxH3ImageConditioning (a newer ComfyUI).")
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        template_lora_name=request.template_lora_name,
        template_lora_strength=request.template_lora_strength,
    )
    clip_source = _build_single_clip_source(
        workflow, allocator=allocator, clip_name=request.text_encoder_name, clip_type="minimax"
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    conditioning_id = allocator.next()
    workflow[conditioning_id] = {
        "class_type": "MiniMaxH3ImageConditioning",
        "inputs": {
            "clip": clip_source,
            "vae": [vae_id, 0],
            "prompt": request.prompt,
            "width": request.width,
            "height": request.height,
        },
    }
    negative_id = _append_conditioning_zero_out_node(
        workflow, allocator=allocator, conditioning_id=[conditioning_id, 0]
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow, node_id=sampler_id, positive_id=[conditioning_id, 0], negative_id=negative_id,
        latent_id=[conditioning_id, 1], request=request, denoise=1.0, model_source=model_source,
    )
    _build_decode_and_save(
        workflow, sampler_id=sampler_id, decode_id=allocator.next(), save_id=allocator.next(),
        vae_source=[vae_id, 0], request=request,
    )
    return workflow


_NON_SD_RUNTIME_BUILDERS: dict[str, Callable[[NormalizedTxt2ImgRequest], dict[str, object]]] = {
    "minimax_h3_image": _build_minimax_h3_image_workflow,
    "moss_image": build_moss_image_workflow,
    "anima": _build_anima_workflow,
    "flux": _build_flux_workflow,
    "hidream": _build_hidream_workflow,
    "chroma": _build_chroma_workflow,
    "flux2_dev": _build_flux2_dev_workflow,
    "ideogram4": _build_ideogram4_workflow,
    "krea2_turbo": _build_krea2_turbo_workflow,
    "klein": lambda request: _build_klein_workflow(request, distilled=False),
    "qwen_image": _build_qwen_image_workflow,
    "qwen_image_21": _build_qwen_image_21_workflow,
    "longcat": _build_longcat_workflow,
    "z_image": _build_z_image_workflow_for_profile,
    "ernie": _build_ernie_workflow_for_profile,
}


def _build_qwen_image_21_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    # CRITICAL: the V3 encoder and cache are both required; older hosts must refuse the
    # request rather than enqueue a graph that loses the reference or cache semantics.
    host_nodes = sys.modules.get("nodes")
    mappings = getattr(host_nodes, "NODE_CLASS_MAPPINGS", None)
    required = {"TextEncodeQwenImage21", "QwenImage21Cache"}
    if isinstance(mappings, Mapping) and not required.issubset(mappings):
        raise ValueError("Qwen Image 2.1 edit requires host nodes TextEncodeQwenImage21 and QwenImage21Cache.")
    if not 1 <= len(request.reference_image_assets) <= 10 or request.main_reference_index != 0:
        raise ValueError("Qwen Image 2.1 edit requires one to ten ordered references with image 1 primary.")
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    cache_id = allocator.next()
    workflow[cache_id] = {
        "class_type": "QwenImage21Cache",
        "inputs": {"model": [unet_id, 0], "device": "auto", "dtype": "default"},
    }
    clip_source = _build_single_clip_source(
        workflow, allocator=allocator, clip_name=request.text_encoder_name, clip_type="qwen_image"
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    encode_inputs: dict[str, object] = {
        "clip": clip_source,
        "vae": [vae_id, 0],
        "prompt": request.prompt,
        "negative_prompt": request.negative_prompt,
        "resolution": request.reference_resolution,
    }
    for index, asset in enumerate(request.reference_image_assets, start=1):
        load_id = allocator.next()
        workflow[load_id] = {
            "class_type": "RookieUILoadAssetImage",
            "inputs": {"asset_handle": asset, "preserve_alpha": True, "first_frame_only": True},
        }
        encode_inputs[f"images.image_{index}"] = [load_id, 0]
    encode_id = allocator.next()
    workflow[encode_id] = {"class_type": "TextEncodeQwenImage21", "inputs": encode_inputs}
    latent_source = [encode_id, 2]
    if request.output_size_mode == "custom":
        latent_id = _append_empty_latent_node(
            workflow, allocator=allocator, class_type="EmptyLatentImage",
            width=request.width, height=request.height, batch_size=1,
        )
        latent_source = [latent_id, 0]
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow, node_id=sampler_id, positive_id=[encode_id, 0], negative_id=[encode_id, 1],
        latent_id=latent_source, request=request, denoise=1.0, model_source=[cache_id, 0],
    )
    _build_decode_and_save(
        workflow, sampler_id=sampler_id, decode_id=allocator.next(), save_id=allocator.next(),
        vae_source=[vae_id, 0], request=request,
    )
    return workflow


def _build_qwen_family_image_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    profile_entry = get_model_family_registry_entry(request.profile)
    encoder_family = str(profile_entry.encoder_family or "").strip().lower()
    if encoder_family == "qwen_image_edit_2511":
        scale_mode = "none"
    else:
        scale_mode = "all" if encoder_family == "qwen_image_edit_plus" else "main_only"
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    references = _build_image_edit_reference_bundle(
        workflow,
        allocator=allocator,
        reference_assets=request.reference_image_assets,
        main_reference_index=request.main_reference_index,
        megapixels=float(request.edit_megapixels or profile_entry.default_edit_megapixels or 1.0),
        scale_mode=scale_mode,
    )
    if encoder_family == "qwen_image_edit_2511":
        scaled_main_image_id = _append_flux_kontext_image_scale_node(
            workflow,
            allocator=allocator,
            image_id=references.main_image_node_id,
        )
        # IMPORTANT: Qwen 2511 defines the scaled selected main as image1; external request order stays unchanged.
        reference_image_node_ids = (scaled_main_image_id,) + tuple(
            image_node_id
            for index, image_node_id in enumerate(references.image_node_ids)
            if index != references.main_reference_index
        )
        latent_image_node_id = scaled_main_image_id
    else:
        reference_image_node_ids = references.image_node_ids
        latent_image_node_id = references.main_image_node_id
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="qwen_image",
    )
    positive_id, negative_id = _build_qwen_family_conditioning_nodes(
        workflow,
        allocator=allocator,
        request=request,
        profile_entry=profile_entry,
        clip_source=clip_source,
        vae_source=[vae_id, 0],
        reference_image_node_ids=reference_image_node_ids,
        main_image_node_id=latent_image_node_id,
    )
    latent_id = _append_vae_encode_node(
        workflow,
        allocator=allocator,
        image_id=latent_image_node_id,
        vae_source=[vae_id, 0],
    )
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        template_lora_names=_resolve_template_owned_lora_chain_names(
            request.template_lora_name,
            chain_mode=profile_entry.template_lora_chain_mode,
        ),
        inline_lora_activations=request.lora_activations,
    )
    model_source = _append_model_sampling_node(
        workflow,
        allocator=allocator,
        class_type="ModelSamplingAuraFlow",
        model_source=model_source,
        shift=_float_or_default(request.shift),
    )
    model_source = _append_cfg_norm_node(
        workflow,
        allocator=allocator,
        model_source=model_source,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_flux_kontext_dev_image_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    profile_entry = get_model_family_registry_entry(request.profile)
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    references = _build_image_edit_reference_bundle(
        workflow,
        allocator=allocator,
        reference_assets=request.reference_image_assets,
        main_reference_index=request.main_reference_index,
        scale_mode="none",
    )
    stitched_reference_ids = (references.main_image_node_id,) + tuple(
        image_node_id
        for index, image_node_id in enumerate(references.image_node_ids)
        if index != references.main_reference_index
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    kontext_reference = _build_flux_kontext_reference_bundle(
        workflow,
        allocator=allocator,
        image_node_ids=stitched_reference_ids,
        vae_source=[vae_id, 0],
    )
    encoder_values = _normalize_encoder_selector_values(request.text_encoder_name)
    if len(encoder_values) != 2:
        raise ValueError("Flux Kontext image-edit profile requires two ordered text encoders.")
    clip_source = _build_flux_dual_clip_source(
        workflow,
        allocator=allocator,
        clip_name_1=encoder_values[0],
        clip_name_2=encoder_values[1],
    )
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        text=request.prompt,
        prompt_encoder="sd15",
    )
    negative_id = _append_conditioning_zero_out_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
    )
    positive_id = _append_reference_latent_chain(
        workflow,
        allocator=allocator,
        conditioning_source=positive_id,
        latent_node_ids=(kontext_reference.latent_node_id,),
    )
    positive_id = _append_flux_guidance_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
        guidance=_float_or_default(request.flux_guidance, profile_entry.default_flux_guidance),
    )
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=kontext_reference.latent_node_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_flux2_image_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    profile_entry = get_model_family_registry_entry(request.profile)
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    references = _build_image_edit_reference_bundle(
        workflow,
        allocator=allocator,
        reference_assets=request.reference_image_assets,
        main_reference_index=request.main_reference_index,
        megapixels=float(request.edit_megapixels or profile_entry.default_edit_megapixels or 1.0),
        scale_mode="main_only",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="flux2",
    )
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        text=request.prompt,
        prompt_encoder="sd15",
    )
    positive_id = _append_flux_guidance_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
        guidance=_float_or_default(request.flux_guidance, profile_entry.default_flux_guidance),
    )
    reference_latent_id = _append_vae_encode_node(
        workflow,
        allocator=allocator,
        image_id=references.main_image_node_id,
        vae_source=[vae_id, 0],
    )
    positive_id = _append_reference_latent_chain(
        workflow,
        allocator=allocator,
        conditioning_source=positive_id,
        latent_node_ids=(reference_latent_id,),
    )
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    sampler_bundle = _append_flux2_advanced_sampler_bundle(
        workflow,
        allocator=allocator,
        model_source=model_source,
        size_image_id=references.main_image_node_id,
        positive_conditioning_source=positive_id,
        steps=request.steps,
        sampler_name=request.sampler_name,
        noise_seed=request.execution_seed,
        batch_size=request.batch_size,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_bundle.sampler_node_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_klein_9b_kv_image_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    profile_entry = get_model_family_registry_entry(request.profile)
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    references = _build_image_edit_reference_bundle(
        workflow,
        allocator=allocator,
        reference_assets=request.reference_image_assets,
        main_reference_index=request.main_reference_index,
        megapixels=float(request.edit_megapixels or profile_entry.default_edit_megapixels or 1.0),
        scale_mode="all",
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="flux2",
    )
    positive_id = prompt_conditioning._append_prompt_encode_node(
        workflow,
        allocator=allocator,
        clip_source=clip_source,
        text=request.prompt,
        prompt_encoder="sd15",
    )
    negative_id = _append_conditioning_zero_out_node(
        workflow,
        allocator=allocator,
        conditioning_id=positive_id,
    )
    reference_latent_ids = _append_reference_vae_latents(
        workflow,
        allocator=allocator,
        image_node_ids=references.image_node_ids,
        vae_source=[vae_id, 0],
    )
    positive_id, negative_id = _append_mirrored_reference_latent_chains(
        workflow,
        allocator=allocator,
        positive_conditioning_source=positive_id,
        negative_conditioning_source=negative_id,
        latent_node_ids=reference_latent_ids,
    )
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    model_source = _append_flux_kv_cache_node(
        workflow,
        allocator=allocator,
        model_source=model_source,
    )
    sampler_bundle = _append_flux2_advanced_sampler_bundle(
        workflow,
        allocator=allocator,
        model_source=model_source,
        size_image_id=references.main_image_node_id,
        positive_conditioning_source=positive_id,
        negative_conditioning_source=negative_id,
        cfg_scale=request.cfg_scale,
        steps=request.steps,
        sampler_name=request.sampler_name,
        noise_seed=request.execution_seed,
        batch_size=request.batch_size,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_bundle.sampler_node_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


def _build_longcat_image_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    profile_entry = get_model_family_registry_entry(request.profile)
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    references = _build_image_edit_reference_bundle(
        workflow,
        allocator=allocator,
        reference_assets=request.reference_image_assets,
        main_reference_index=request.main_reference_index,
        megapixels=float(request.edit_megapixels or profile_entry.default_edit_megapixels or 1.0),
        scale_mode="main_only",
        resolution_steps=16,
    )
    vae_id = allocator.next()
    workflow[vae_id] = _build_vae_loader_node(request.vae_name)
    clip_source = _build_single_clip_source(
        workflow,
        allocator=allocator,
        clip_name=request.text_encoder_name,
        clip_type="longcat_image",
    )
    positive_id = _append_qwen_image_edit_encode_node(
        workflow,
        allocator=allocator,
        prompt_text=request.prompt,
        clip_source=clip_source,
        vae_source=[vae_id, 0],
        image_id=references.main_image_node_id,
    )
    negative_id = _append_qwen_image_edit_encode_node(
        workflow,
        allocator=allocator,
        prompt_text=request.negative_prompt,
        clip_source=clip_source,
        vae_source=[vae_id, 0],
        image_id=references.main_image_node_id,
    )
    guidance = _float_or_default(request.flux_guidance, profile_entry.default_flux_guidance)
    positive_id = _append_flux_reference_method_branch(
        workflow,
        allocator=allocator,
        conditioning_source=positive_id,
        guidance=guidance,
        reference_method="index",
    )
    negative_id = _append_flux_reference_method_branch(
        workflow,
        allocator=allocator,
        conditioning_source=negative_id,
        guidance=guidance,
        reference_method="index",
    )
    latent_id = _append_vae_encode_node(
        workflow,
        allocator=allocator,
        image_id=references.main_image_node_id,
        vae_source=[vae_id, 0],
    )
    unet_id = allocator.next()
    workflow[unet_id] = _build_unet_loader_node(request.checkpoint_name)
    model_source = _append_model_only_lora_chain(
        workflow,
        allocator=allocator,
        model_source=[unet_id, 0],
        inline_lora_activations=request.lora_activations,
    )
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_id,
        negative_id=negative_id,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    decode_id = allocator.next()
    save_id = allocator.next()
    _build_decode_and_save(
        workflow,
        sampler_id=sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        vae_source=[vae_id, 0],
        request=request,
    )
    return workflow


_NON_SD_EDIT_RUNTIME_BUILDERS: dict[str, Callable[[NormalizedImg2ImgRequest], dict[str, object]]] = {
    "qwen_image_21_edit": _build_qwen_image_21_edit_workflow,
    "qwen_image_edit": _build_qwen_family_image_edit_workflow,
    "flux_kontext_dev_edit": _build_flux_kontext_dev_image_edit_workflow,
    "flux2_image_edit": _build_flux2_image_edit_workflow,
    "klein_9b_kv_image_edit": _build_klein_9b_kv_image_edit_workflow,
    "longcat_image_edit": _build_longcat_image_edit_workflow,
}

# IMPORTANT: keep manifest-declared adapter IDs and executable flow dispatch in
# lockstep; deferred/reference-only adapters must not remain reachable by a
# stale builder-map key.
assert_runtime_adapter_bindings(
    list_model_family_registry_entries(),
    adapter_by_profile=_NON_SD_RUNTIME_ADAPTER_BY_PROFILE,
    txt2img_builders=_NON_SD_RUNTIME_BUILDERS,
    edit_builders=_NON_SD_EDIT_RUNTIME_BUILDERS,
    deferred_profile_ids=CURRENT_HOST_DEFERRED_PROFILE_IDS,
)


def build_non_sd_txt2img_workflow(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    profile_id = str(request.profile or "").strip().lower()
    adapter_id = _NON_SD_RUNTIME_ADAPTER_BY_PROFILE.get(profile_id, "")
    builder = _NON_SD_RUNTIME_BUILDERS.get(adapter_id)
    if builder is None:
        raise ValueError(f"Unsupported official non-SD txt2img profile: {request.profile}")
    return builder(request)


def build_non_sd_edit_workflow(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    profile_id = str(request.profile or "").strip().lower()
    adapter_id = _NON_SD_RUNTIME_ADAPTER_BY_PROFILE.get(profile_id, "")
    builder = _NON_SD_EDIT_RUNTIME_BUILDERS.get(adapter_id)
    if builder is not None:
        return builder(request)
    raise ValueError(f"Unsupported official non-SD edit profile: {request.profile}")
