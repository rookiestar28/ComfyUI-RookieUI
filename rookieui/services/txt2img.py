from __future__ import annotations

from rookieui.contracts.generation import NormalizedTxt2ImgRequest, Txt2ImgRequest
from rookieui.contracts.model_family_registry import ModelFamilyRegistryEntry, get_model_family_registry_entry
from rookieui.contracts.prompt_dsl import PromptPreprocessResult, PromptSemanticPlan
from rookieui.contracts.qwen_image_21_assets import qwen_image_21_asset_role, require_qwen_image_21_asset_role
from rookieui.contracts.moss_image import (
    MOSS_IMAGE_PROFILE_IDS, is_moss_exclusive_asset, matches_moss_asset, normalize_moss_options,
)
from rookieui.contracts.minimax_h3_image_assets import (
    MINIMAX_H3_IMAGE_PROFILE_IDS, can_be_minimax_h3_image_file, minimax_h3_image_asset_role,
)
from rookieui.contracts.aliases import (
    HIRES_UPSCALE_METHODS as _HIRES_UPSCALE_METHODS,
    TEXT_ENCODER_LOCKED_PROFILES as _TEXT_ENCODER_LOCKED_PROFILES,
)
from rookieui.security.request_guard import (
    normalize_option_label,
    normalize_prompt_text,
    resolve_execution_seed,
    resolve_inventory_selector,
    validate_seed_range,
)
from rookieui.services.ideogram4 import IDEOGRAM4_MODE_CONTRACTS, normalize_ideogram4_mode
from rookieui.services.model_inventory import (
    discover_model_inventory,
    missing_selector_message,
    resolve_ideogram4_unconditional_selector_context,
    resolve_aux_text_encoder_selector_context,
    resolve_primary_model_selector_context,
    resolve_template_lora_selector_context,
    resolve_text_encoder_selector_context,
    resolve_vae_selector_context,
)
from rookieui.services.parity_matrix import (
    get_parity_profile,
    normalize_sampler_name,
)
from rookieui.services.compatibility import validate_sampler_name
from rookieui.services.profile_features import ensure_request_supported, ensure_surface_supported
from rookieui.services.coercion import (
    coerce_bool as _coerce_bool,
    coerce_float as _coerce_float,
    coerce_int as _coerce_int,
)
from rookieui.services.prompt_dsl import (
    collect_model_only_lora_drift_warnings,
    merge_lora_activations,
    preprocess_prompt_bundle,
)
from rookieui.services.adetailer import normalize_adetailer_payload
from rookieui.services.controlnet import normalize_controlnet_units
from rookieui.services.effective_parameter_policy import (
    resolve_effective_negative_prompt,
    resolve_effective_scheduler,
)

_MIN_DIMENSION = 64
_MIN_STEPS = 1
_MAX_STEPS = 150
_MIN_CFG = 1.0
_MAX_CFG = 30.0
_MAX_BATCH_SIZE = 8
_MAX_BATCH_COUNT = 32
_MIN_LORA_STRENGTH = -4.0
_MAX_LORA_STRENGTH = 4.0
_MIN_HIRES_SCALE = 1.0
_MAX_HIRES_SCALE = 2.5
_MIN_HIRES_DENOISE = 0.1
_MAX_HIRES_DENOISE = 1.0
_DEFAULT_HIRES_SCALE = 1.5
_DEFAULT_HIRES_DENOISE = 0.35
_DEFAULT_HIRES_UPSCALE_METHOD = "bislerp"
_DEFAULT_DTYPE_PROFILE = "automatic"
_MIN_SHIFT = 0.0
_MAX_SHIFT = 20.0
_MIN_FLUX_GUIDANCE = 0.0
_MAX_FLUX_GUIDANCE = 20.0
_MIN_EDIT_MEGAPIXELS = 0.25
_DTYPE_PROFILE_ALIASES = {
    "automatic": {"automatic"},
    "automatic_fp16_lora": {"automatic_fp16_lora", "automatic (fp16 lora)", "automatic fp16 lora"},
    "nf4": {"nf4"},
    "fp4": {"fp4"},
    "float8_e4m3fn": {"float8_e4m3fn", "float8-e4m3fn"},
    "float8_e5m2": {"float8_e5m2", "float8-e5m2"},
}


def _is_unresolved_inventory_selector(value: str) -> bool:
    normalized = str(value or "").strip().lower()
    return normalized in {"", "automatic", "__host_default__"}


def _coerce_dimension(
    value: int | None,
    default_value: int,
    *,
    field_name: str,
    applied_defaults: list[str],
    profile_entry: ModelFamilyRegistryEntry,
) -> int:
    if value is None:
        applied_defaults.append(field_name)
        value = default_value

    normalized = _coerce_int(value, field_name)
    maximum = profile_entry.max_dimension
    if normalized < _MIN_DIMENSION or normalized > maximum:
        raise ValueError(
            f"{field_name} must be between {_MIN_DIMENSION} and {maximum} for {profile_entry.title}, not {normalized}."
        )
    if normalized % profile_entry.dimension_step != 0:
        raise ValueError(f"{field_name} must be divisible by {profile_entry.dimension_step}.")
    return normalized


def _require_area_within_limit(width: int, height: int, profile_entry: ModelFamilyRegistryEntry) -> None:
    limit = profile_entry.max_area_megapixels
    if limit and width * height > limit * 1024 * 1024:
        raise ValueError(
            f"width x height is {width * height / (1024 * 1024):.2f} MP; "
            f"{profile_entry.title} allows at most {limit:g} MP."
        )


def _coerce_steps(value: int | None, default_value: int, applied_defaults: list[str]) -> int:
    if value is None:
        applied_defaults.append("steps")
        value = default_value

    normalized = _coerce_int(value, "steps")
    if normalized < _MIN_STEPS or normalized > _MAX_STEPS:
        raise ValueError(f"steps must be between {_MIN_STEPS} and {_MAX_STEPS}.")
    return normalized


def _coerce_cfg_scale(
    value: float | None,
    default_value: float,
    applied_defaults: list[str],
) -> float:
    if value is None:
        applied_defaults.append("cfg_scale")
        value = default_value

    normalized = round(_coerce_float(value, "cfg_scale"), 2)
    if normalized < _MIN_CFG or normalized > _MAX_CFG:
        raise ValueError(f"cfg_scale must be between {_MIN_CFG} and {_MAX_CFG}.")
    return normalized


def _coerce_optional_profile_float(
    value: float | None,
    default_value: float | None,
    applied_defaults: list[str],
    *,
    field_name: str,
    minimum: float,
    maximum: float,
) -> float | None:
    if default_value is None and (value is None or value == ""):
        return None
    if value is None or value == "":
        applied_defaults.append(field_name)
        value = default_value
    if value is None:
        return None
    normalized = round(_coerce_float(value, field_name), 3)
    if normalized < minimum or normalized > maximum:
        raise ValueError(f"{field_name} must be between {minimum} and {maximum}.")
    return normalized


def _coerce_hires_steps(
    value: int | None,
    default_value: int,
    applied_defaults: list[str],
) -> int:
    if value is None:
        applied_defaults.append("hires_steps")
        value = default_value
    normalized = _coerce_int(value, "hires_steps")
    # IMPORTANT: A1111 treats hires_steps=0 as "reuse the original step count"; XYZ parity
    # and shared txt2img/img2img normalization must preserve that sentinel instead of rejecting it.
    if normalized < 0 or normalized > _MAX_STEPS:
        raise ValueError(f"hires_steps must be between 0 and {_MAX_STEPS}.")
    return normalized


def _coerce_dtype_profile(value: str | None, applied_defaults: list[str]) -> str:
    if value is None or (isinstance(value, str) and not value.strip()):
        applied_defaults.append("dtype_profile")
        return _DEFAULT_DTYPE_PROFILE

    normalized = normalize_option_label(value, "dtype_profile", max_length=48).lower().replace("-", "_")
    for profile_id, aliases in _DTYPE_PROFILE_ALIASES.items():
        if normalized == profile_id or normalized in {alias.replace("-", "_") for alias in aliases}:
            return profile_id

    raise ValueError("dtype_profile is unsupported.")


def _coerce_prompt_enhancement_enabled(
    value: object,
    default_value: bool,
    applied_defaults: list[str],
) -> bool:
    if value is None or value == "":
        applied_defaults.append("prompt_enhancement_enabled")
        return default_value
    return _coerce_bool(value, "prompt_enhancement_enabled")


def _resolve_diffusion_text_encoder_selector(
    raw_value: str,
    *,
    inventory_selectors: list[str],
    default_value: str,
    strict_match: bool,
) -> str:
    composite_value = str(raw_value or "").strip() or str(default_value or "").strip()
    if not composite_value:
        return ""
    selectors = [token.strip() for token in composite_value.split("|") if token.strip()]
    if not selectors:
        return ""
    resolved = [
        resolve_inventory_selector(
            selector,
            "text_encoder_name",
            default_value="",
            inventory_selectors=inventory_selectors,
            strict_match=strict_match,
        )
        for selector in selectors
    ]
    # CRITICAL: check each resolved bundle component, not the pipe-delimited
    # string; otherwise a prompt enhancer can bypass generation-role admission.
    if any(qwen_image_21_asset_role(selector) == "prompt_enhancers" for selector in resolved):
        raise ValueError("Qwen Image 2.1 prompt enhancers cannot be used as generation text encoders.")
    # CRITICAL: preserve ordered composite encoder bundles for official template-backed non-SD profiles;
    # collapsing them back to one selector breaks Flux dual-encoder and HiDream quadruple-encoder loader topology.
    return "|".join(resolved)


def _coerce_lora_selector(
    value: str | None,
    *,
    inventory_selectors: list[str] | None = None,
    strict_match: bool = False,
) -> str:
    return resolve_inventory_selector(
        value,
        "lora_name",
        default_value="",
        inventory_selectors=inventory_selectors,
        strict_match=strict_match,
    )


def _resolve_template_lora_selector(
    raw_value: str | None,
    *,
    profile_id: str,
    inventory_selectors: list[str] | None,
    strict_match: bool,
) -> str:
    normalized_value = str(raw_value or "").strip()
    if normalized_value:
        return resolve_inventory_selector(
            normalized_value,
            "template_lora_name",
            default_value="",
            inventory_selectors=inventory_selectors,
            strict_match=strict_match,
        )
    return ""


def _coerce_lora_strength(value: object, field_name: str) -> float:
    normalized = round(_coerce_float(value, field_name), 2)
    if normalized < _MIN_LORA_STRENGTH or normalized > _MAX_LORA_STRENGTH:
        raise ValueError(
            f"{field_name} must be between {_MIN_LORA_STRENGTH} and {_MAX_LORA_STRENGTH}."
        )
    return normalized


def normalize_txt2img_request(payload: dict[str, object]) -> NormalizedTxt2ImgRequest:
    if not isinstance(payload, dict):
        raise ValueError("Txt2Img request payload must be an object.")

    request = Txt2ImgRequest(**payload)
    prompt = normalize_prompt_text(request.prompt, "prompt", required=True)
    negative_prompt = normalize_prompt_text(request.negative_prompt, "negative_prompt")

    profile = get_parity_profile(normalize_option_label(request.profile, "profile", max_length=32))
    profile_entry = get_model_family_registry_entry(profile.id)
    ensure_surface_supported(profile_entry, "txt2img")
    moss_options = normalize_moss_options(request.moss_options, default_slg=profile_entry.default_moss_slg_enabled)
    negative_resolution = resolve_effective_negative_prompt(profile_entry, negative_prompt)
    negative_prompt = negative_resolution.value
    parameter_warnings = list(negative_resolution.warnings)
    parameter_warning_codes = list(negative_resolution.warning_codes)
    inventory = discover_model_inventory()
    inventory_is_host = inventory.source == "host"
    applied_defaults: list[str] = []
    dtype_profile = _coerce_dtype_profile(request.dtype_profile, applied_defaults)
    lora_name = _coerce_lora_selector(
        request.lora_name,
        inventory_selectors=inventory.loras,
        strict_match=inventory_is_host,
    )
    lora_strength_model = _coerce_lora_strength(request.lora_strength_model, "lora_strength_model")
    lora_strength_clip = _coerce_lora_strength(request.lora_strength_clip, "lora_strength_clip")
    raw_template_lora_name = str(request.template_lora_name or "").strip()
    if request.template_lora_enabled is None:
        template_lora_enabled = bool(raw_template_lora_name) or profile_entry.default_template_lora_enabled
        applied_defaults.append("template_lora_enabled")
    else:
        template_lora_enabled = _coerce_bool(request.template_lora_enabled, "template_lora_enabled")
    if request.template_lora_strength is None:
        template_lora_strength = profile_entry.default_template_lora_strength
        applied_defaults.append("template_lora_strength")
    else:
        template_lora_strength = _coerce_lora_strength(
            request.template_lora_strength,
            "template_lora_strength",
        )
    template_lora_trigger_word = normalize_prompt_text(
        request.template_lora_trigger_word,
        "template_lora_trigger_word",
        max_length=256,
    )
    if not template_lora_trigger_word and template_lora_enabled:
        template_lora_trigger_word = profile_entry.default_template_lora_trigger_word
        if template_lora_trigger_word:
            applied_defaults.append("template_lora_trigger_word")
    if profile.id == "krea2_turbo" and template_lora_enabled and template_lora_trigger_word:
        prompt = f"{prompt}, {template_lora_trigger_word}"
    ideogram_mode = normalize_ideogram4_mode(request.ideogram_mode) if profile.id == "ideogram4" else ""
    if profile.id == "ideogram4":
        if request.ideogram_mode is None or not str(request.ideogram_mode).strip():
            applied_defaults.append("ideogram_mode")
        steps = IDEOGRAM4_MODE_CONTRACTS[ideogram_mode].steps
        if request.steps != steps:
            applied_defaults.append("steps")
    elif profile.id == "flux2_dev":
        steps = 8 if template_lora_enabled else 20
        if request.steps != steps:
            applied_defaults.append("steps")
    else:
        steps = _coerce_steps(request.steps, profile.default_steps, applied_defaults)
    if profile.id == "qwen_image_21" or profile.id in MOSS_IMAGE_PROFILE_IDS | MINIMAX_H3_IMAGE_PROFILE_IDS:
        # CRITICAL: this host node consumes authored text directly; A1111 parsing would rewrite
        # instructions and silently change the new model's positive/negative conditioning.
        prompt_preprocess = PromptPreprocessResult(
            cleaned_prompt=prompt,
            cleaned_negative_prompt=negative_prompt,
            prompt_semantics=PromptSemanticPlan.empty(prompt),
            negative_prompt_semantics=PromptSemanticPlan.empty(negative_prompt),
        )
    else:
        prompt_preprocess = preprocess_prompt_bundle(
            prompt,
            negative_prompt,
            step_count=steps,
            inventory_loras=inventory.loras,
            inventory_embeddings=inventory.embeddings,
            strict_match=inventory_is_host,
        )
    prompt = prompt_preprocess.cleaned_prompt
    negative_prompt = prompt_preprocess.cleaned_negative_prompt
    lora_activations = merge_lora_activations(
        prompt_preprocess.lora_activations,
        explicit_lora_name=lora_name,
        explicit_strength_model=lora_strength_model,
        explicit_strength_clip=lora_strength_clip,
    )

    width = _coerce_dimension(
        request.width,
        profile.default_width,
        field_name="width",
        applied_defaults=applied_defaults,
        profile_entry=profile_entry,
    )
    height = _coerce_dimension(
        request.height,
        profile.default_height,
        field_name="height",
        applied_defaults=applied_defaults,
        profile_entry=profile_entry,
    )
    _require_area_within_limit(width, height, profile_entry)
    if profile.id in MOSS_IMAGE_PROFILE_IDS and (width % 16 or height % 16):
        raise ValueError('MOSS width and height must be divisible by 16.')
    cfg_scale = _coerce_cfg_scale(
        request.cfg_scale,
        profile.default_cfg_scale,
        applied_defaults,
    )
    if profile.id == "qwen_image_21" and negative_prompt and cfg_scale <= 1.0:
        parameter_warnings.append("Qwen Image 2.1 encodes the negative prompt, but CFG 1 does not apply it during sampling.")
        parameter_warning_codes.append("QWEN21_NEGATIVE_CFG_ONE")
    shift = _coerce_optional_profile_float(
        request.shift,
        profile_entry.default_shift,
        applied_defaults,
        field_name="shift",
        minimum=_MIN_SHIFT,
        maximum=_MAX_SHIFT,
    )
    flux_guidance = _coerce_optional_profile_float(
        request.flux_guidance,
        profile_entry.default_flux_guidance,
        applied_defaults,
        field_name="flux_guidance",
        minimum=_MIN_FLUX_GUIDANCE,
        maximum=_MAX_FLUX_GUIDANCE,
    )
    # CRITICAL: txt2img receives the same frontend preset payload shape as non-SD edit flows.
    # Keep this field contract-visible so hidden/empty controls do not crash before validation.
    edit_megapixels = _coerce_optional_profile_float(
        request.edit_megapixels,
        profile_entry.default_edit_megapixels,
        applied_defaults,
        field_name="edit_megapixels",
        minimum=_MIN_EDIT_MEGAPIXELS,
        maximum=profile_entry.max_edit_megapixels,
    )

    sampler_input = normalize_option_label(request.sampler_name, "sampler_name")
    if not sampler_input:
        applied_defaults.append("sampler_name")
        sampler_input = profile.default_sampler
    sampler_name = validate_sampler_name(normalize_sampler_name(sampler_input))

    scheduler_input = normalize_option_label(request.scheduler_name, "scheduler_name")
    scheduler_resolution = resolve_effective_scheduler(
        profile_entry,
        sampler_name=sampler_input or profile.default_sampler,
        scheduler_input=scheduler_input,
        default_scheduler=profile.default_scheduler,
    )
    scheduler_name = scheduler_resolution.value
    parameter_warnings.extend(scheduler_resolution.warnings)
    parameter_warning_codes.extend(scheduler_resolution.warning_codes)
    if request.scheduler_name is None:
        applied_defaults.append("scheduler_name")

    batch_size = _coerce_int(request.batch_size, "batch_size")
    batch_count = _coerce_int(request.batch_count, "batch_count")
    if batch_size < 1 or batch_size > _MAX_BATCH_SIZE:
        raise ValueError(f"batch_size must be between 1 and {_MAX_BATCH_SIZE}.")
    if profile.id in MINIMAX_H3_IMAGE_PROFILE_IDS and batch_size > 1:
        # The host's model raises "MiniMax H3 supports batch size 1" during sampling.
        raise ValueError("MiniMax H3-Image makes one picture per pass: set Batch size to 1 and use Batch count.")
    if batch_count < 1 or batch_count > _MAX_BATCH_COUNT:
        raise ValueError(f"batch_count must be between 1 and {_MAX_BATCH_COUNT}.")

    clip_skip = request.clip_skip
    if clip_skip is None:
        applied_defaults.append("clip_skip")
        clip_skip = profile.default_clip_skip
    clip_skip = _coerce_int(clip_skip, "clip_skip")
    if clip_skip < 1 or clip_skip > 12:
        raise ValueError("clip_skip must be between 1 and 12.")
    if profile.id in MOSS_IMAGE_PROFILE_IDS and clip_skip != 1:
        raise ValueError('MOSS uses native CLIP depth; clip_skip must be 1.')
    if not profile.supports_clip_skip:
        clip_skip = 1

    primary_model_category, primary_model_selectors, primary_model_default = resolve_primary_model_selector_context(
        profile.id, inventory
    )
    # CRITICAL: Z-Image ControlNet files are ComfyUI model patches; routing them through generic controlnet
    # inventory makes strict host validation reject the official Turbo graph before translation.
    controlnet_inventory_models = (
        inventory.model_patches
        if profile.id == "z_image_turbo" and primary_model_category == "diffusion_models"
        else inventory.controlnet
    )
    controlnet_units, controlnet_warning_codes, controlnet_warnings = normalize_controlnet_units(
        payload,
        inventory_models=controlnet_inventory_models,
        strict_model_match=inventory_is_host,
        warn_on_prepared_map_module=profile.id != "z_image_turbo",
    )
    # IMPORTANT: keep ADetailer normalization detached from main ControlNet ownership here.
    # Later refinement runtime work depends on this seam so per-unit overrides do not pollute base generation units.
    adetailer = normalize_adetailer_payload(
        payload,
        profile_id=profile.id,
        surface="txt2img",
        strict_inventory_match=inventory_is_host,
        primary_controlnet_unit_count=len([unit for unit in controlnet_units if unit.enabled]),
    )

    # CRITICAL: host-backed defaults arrive as sentinel strings from request/dataclass/UI contracts;
    # convert them back to unresolved state before strict host matching or bare generate requests fail early.
    raw_checkpoint_selector = "" if _is_unresolved_inventory_selector(request.checkpoint_name) else request.checkpoint_name
    raw_vae_selector = "" if _is_unresolved_inventory_selector(request.vae_name) else request.vae_name
    raw_text_encoder_selector = (
        "" if _is_unresolved_inventory_selector(request.text_encoder_name) else request.text_encoder_name
    )
    checkpoint_name = resolve_inventory_selector(
        raw_checkpoint_selector,
        "checkpoint_name",
        default_value=primary_model_default,
        inventory_selectors=primary_model_selectors,
        strict_match=inventory_is_host,
    )
    ideogram_unconditional_model_name = ""
    if profile.id == "ideogram4":
        ideogram_unconditional_model_name = resolve_ideogram4_unconditional_selector_context(inventory)
        if not ideogram_unconditional_model_name:
            raise ValueError(
                "Ideogram v4 unconditional model is missing from the host diffusion_models inventory. "
                "Install the official unconditional model and refresh the ComfyUI model inventory."
            )
    vae_name = resolve_inventory_selector(
        raw_vae_selector,
        "vae_name",
        # CRITICAL: diffusion-model families need profile-aware VAE fallback;
        # a mismatched global VAE often only surfaces as corrupted final decode output.
        default_value=resolve_vae_selector_context(profile.id, inventory),
        inventory_selectors=inventory.vae,
        strict_match=inventory_is_host,
    )
    text_encoder_default = resolve_text_encoder_selector_context(profile.id, inventory)
    aux_text_encoder_name = resolve_aux_text_encoder_selector_context(profile.id, inventory)
    template_lora_name = _resolve_template_lora_selector(
        request.template_lora_name,
        profile_id=profile.id,
        inventory_selectors=inventory.loras,
        strict_match=inventory_is_host,
    )
    if template_lora_enabled and not template_lora_name:
        template_lora_name = resolve_template_lora_selector_context(profile.id, inventory)
    if template_lora_enabled and not template_lora_name and profile.id in {"flux2_dev", "krea2_turbo"}:
        raise ValueError(
            f"{profile_entry.title} enabled template LoRA is missing from the host loras inventory. "
            "Install the official LoRA or disable the template LoRA option."
        )
    if not template_lora_enabled:
        template_lora_name = ""
    text_encoder_name = resolve_inventory_selector(
        raw_text_encoder_selector,
        "text_encoder_name",
        # IMPORTANT: use profile-aware default so diffusion-model presets do not inherit a mismatched global text encoder.
        default_value=text_encoder_default,
        inventory_selectors=inventory.text_encoders,
        strict_match=inventory_is_host,
    )
    if profile.id in _TEXT_ENCODER_LOCKED_PROFILES:
        # IMPORTANT: SD1.5 and SDXL use model-native text encoders in A1111-style flow; keep standalone selector disabled to prevent decorative mismatches.
        text_encoder_name = ""
    if primary_model_category == "diffusion_models":
        text_encoder_name = _resolve_diffusion_text_encoder_selector(
            raw_text_encoder_selector,
            inventory_selectors=inventory.text_encoders,
            default_value=text_encoder_default,
            strict_match=inventory_is_host,
        )
        # CRITICAL: diffusion families do not support global text encoder/VAE defaults; unresolved/Automatic selectors must fail fast instead of silently degrading final decode quality.
        if _is_unresolved_inventory_selector(text_encoder_name):
            raise ValueError(missing_selector_message("text_encoder_name", profile.id))
        if _is_unresolved_inventory_selector(vae_name):
            raise ValueError(missing_selector_message("vae_name", profile.id))
        if profile.id in {"ernie_image", "ernie_image_turbo"} and not aux_text_encoder_name:
            raise ValueError(
                f"aux_text_encoder_name requires a family-specific host selector for profile '{profile.id}'."
            )
        chosen_files = (
            ("diffusion_models", checkpoint_name), ("text_encoders", text_encoder_name), ("vae", vae_name),
        )
        if profile.id in MINIMAX_H3_IMAGE_PROFILE_IDS:
            for role, selector in chosen_files:
                if not can_be_minimax_h3_image_file(selector, role):
                    raise ValueError(f"MiniMax H3-Image {role}: the selected file belongs to another model.")
        elif any(minimax_h3_image_asset_role(selector) for _, selector in chosen_files):
            raise ValueError(f"MiniMax H3-Image files require profile 'minimax_h3_image', not '{profile.id}'.")
        if profile.id == "qwen_image_21":
            require_qwen_image_21_asset_role(checkpoint_name, "diffusion_models")
            require_qwen_image_21_asset_role(text_encoder_name, "text_encoders")
            require_qwen_image_21_asset_role(vae_name, "vae")
            if inventory_is_host and (
                checkpoint_name not in inventory.diffusion_models
                or text_encoder_name not in inventory.text_encoders
                or vae_name not in inventory.vae
            ):
                raise ValueError("Qwen Image 2.1 requires all three exact selectors in the host model inventory.")
        elif any(qwen_image_21_asset_role(value) for value in (checkpoint_name, text_encoder_name, vae_name)):
            raise ValueError(f"Qwen Image 2.1 assets require profile 'qwen_image_21', not '{profile.id}'.")
        if profile.id in MOSS_IMAGE_PROFILE_IDS:
            for role, selector in (('diffusion_models', checkpoint_name), ('text_encoders', text_encoder_name), ('vae', vae_name)):
                if not matches_moss_asset(profile.id, selector, role):
                    raise ValueError(f'MOSS {role} requires the matching official generation selector.')
                if inventory_is_host and selector not in getattr(inventory, role):
                    raise ValueError(f'MOSS {role} requires a registered host selector.')
        elif any(is_moss_exclusive_asset(value) for value in (checkpoint_name, text_encoder_name)):
            raise ValueError('MOSS generation assets require a matching MOSS Image profile.')
        if profile.id == "qwen_image" and _is_unresolved_inventory_selector(checkpoint_name):
            raise ValueError("qwen_image requires a legacy 2512 diffusion model; 2.1 assets are incompatible.")
    missing_template_lora_warning = ""
    # A LoRA that is switched off has an empty name by rule (above), so the name alone does not say it is missing.
    if (
        primary_model_category == "diffusion_models"
        and template_lora_enabled
        and profile_entry.template_lora_visible
        and profile_entry.official_template_lora_label
        and not template_lora_name
    ):
        # DEBUG HOTSPOT: missing official template LoRA is a parity warning, not a generation blocker.
        missing_template_lora_warning = (
            f"Official {profile_entry.title} template LoRA "
            f"'{profile_entry.official_template_lora_label}' is missing from host inventory; "
            "generation will continue without template-owned LoRA parity. "
            "To add a LoRA manually in RookieUI, use <lora:model_name:1> in the prompt."
        )
    seed = validate_seed_range(_coerce_int(request.seed, "seed"))
    execution_seed = resolve_execution_seed(seed)
    seed_extra = _coerce_bool(request.seed_extra, "seed_extra")
    prompt_enhancement_enabled = _coerce_prompt_enhancement_enabled(
        request.prompt_enhancement_enabled,
        profile_entry.default_prompt_enhancement_enabled,
        applied_defaults,
    )
    hires_enabled = _coerce_bool(request.hires_enabled, "hires_enabled")
    default_hires_steps = max(10, min(_MAX_STEPS, round(steps * 0.5)))
    if hires_enabled:
        # CRITICAL: disabled hires controls must never block base txt2img requests.
        hires_scale = round(_coerce_float(request.hires_scale, "hires_scale"), 2)
        if hires_scale < _MIN_HIRES_SCALE or hires_scale > _MAX_HIRES_SCALE:
            raise ValueError(f"hires_scale must be between {_MIN_HIRES_SCALE} and {_MAX_HIRES_SCALE}.")
        hires_steps = _coerce_hires_steps(request.hires_steps, default_hires_steps, applied_defaults)
        if hires_steps == 0:
            hires_steps = steps
        hires_denoise = round(_coerce_float(request.hires_denoise, "hires_denoise"), 2)
        if hires_denoise < _MIN_HIRES_DENOISE or hires_denoise > _MAX_HIRES_DENOISE:
            raise ValueError(
                f"hires_denoise must be between {_MIN_HIRES_DENOISE} and {_MAX_HIRES_DENOISE}."
            )
        hires_upscale_method = normalize_option_label(
            request.hires_upscale_method,
            "hires_upscale_method",
            max_length=32,
        ) or _DEFAULT_HIRES_UPSCALE_METHOD
        if hires_upscale_method not in _HIRES_UPSCALE_METHODS:
            raise ValueError("hires_upscale_method is unsupported.")
    else:
        hires_scale = _DEFAULT_HIRES_SCALE
        hires_steps = default_hires_steps
        hires_denoise = _DEFAULT_HIRES_DENOISE
        hires_upscale_method = _DEFAULT_HIRES_UPSCALE_METHOD

    prompt_warnings = list(prompt_preprocess.prompt_warnings)
    prompt_warning_codes = list(prompt_preprocess.warning_codes)
    if missing_template_lora_warning:
        prompt_warnings.append(missing_template_lora_warning)
        prompt_warning_codes.append("TEMPLATE_LORA_MISSING")
    unit_loras = [activation for unit in adetailer.units for activation in unit.lora_activations]
    if primary_model_category == "diffusion_models" and (lora_activations or unit_loras):
        model_only_warnings, model_only_warning_codes = collect_model_only_lora_drift_warnings(
            [*lora_activations, *unit_loras]
        )
        prompt_warnings.extend(model_only_warnings)
        prompt_warning_codes.extend(model_only_warning_codes)

    if profile.id == "qwen_image_21":
        if lora_name or lora_activations or template_lora_enabled or template_lora_name or "<lora:" in prompt.lower():
            raise ValueError("Qwen Image 2.1 does not support RookieUI LoRA controls in this profile.")
        if shift is not None or flux_guidance is not None or edit_megapixels is not None:
            raise ValueError("Qwen Image 2.1 does not use legacy shift, guidance, or edit-megapixels controls.")
        if prompt_enhancement_enabled or dtype_profile != "automatic":
            raise ValueError("Qwen Image 2.1 requires raw prompts and automatic dtype selection.")

    if profile.id in MINIMAX_H3_IMAGE_PROFILE_IDS:
        # The Lora tab and Diffusion in Low Bits stay usable for this model: name the control, never drop its value.
        if lora_name or lora_activations:
            raise ValueError(
                "MiniMax H3-Image does not take the LoRA chosen in the Lora tab: clear it there (Clear LoRA), "
                "or choose it as Template LoRA."
            )
        if "<lora:" in prompt.lower():
            raise ValueError(
                "MiniMax H3-Image does not read <lora:...> tags: remove the tag from the prompt "
                "and choose the file as Template LoRA."
            )
        if template_lora_trigger_word:
            raise ValueError(
                "MiniMax H3-Image does not add a Trigger Word to the prompt: leave it empty "
                "and write the word in the prompt."
            )
        if template_lora_enabled and not template_lora_name:
            raise ValueError("Template LoRA is on but none is chosen: choose one or switch it off.")
        if shift is not None or flux_guidance is not None or edit_megapixels is not None:
            raise ValueError("MiniMax H3-Image does not use shift, guidance or edit-megapixels controls.")
        if prompt_enhancement_enabled:
            raise ValueError("MiniMax H3-Image sends the prompt as typed: switch Prompt Enhancement off.")
        if dtype_profile != "automatic":
            raise ValueError("MiniMax H3-Image does not use Diffusion in Low Bits: set it to Automatic.")

    if profile.id in MOSS_IMAGE_PROFILE_IDS:
        if lora_name or lora_activations or template_lora_enabled or template_lora_name:
            raise ValueError('MOSS does not support LoRA, Hires, ControlNet or ADetailer controls.')
        if shift is not None or flux_guidance is not None or edit_megapixels is not None:
            raise ValueError('MOSS uses native sampling without shift, guidance or edit controls.')
        if prompt_enhancement_enabled or dtype_profile != 'automatic' or clip_skip != 1:
            raise ValueError('MOSS requires raw prompts, automatic dtype and native CLIP depth.')

    normalized = NormalizedTxt2ImgRequest(
        moss_options=moss_options,
        prompt=prompt,
        negative_prompt=negative_prompt,
        profile=profile.id,
        base_family=profile.base_family,
        primary_model_category=primary_model_category,
        prompt_encoder=profile.prompt_encoder,
        dtype_profile=dtype_profile,
        lora_name=lora_name,
        lora_strength_model=lora_strength_model,
        lora_strength_clip=lora_strength_clip,
        checkpoint_name=checkpoint_name,
        vae_name=vae_name,
        text_encoder_name=text_encoder_name,
        aux_text_encoder_name=aux_text_encoder_name,
        template_lora_name=template_lora_name,
        template_lora_enabled=template_lora_enabled,
        template_lora_strength=template_lora_strength,
        template_lora_trigger_word=template_lora_trigger_word,
        width=width,
        height=height,
        steps=steps,
        cfg_scale=cfg_scale,
        shift=shift,
        flux_guidance=flux_guidance,
        edit_megapixels=edit_megapixels,
        sampler_name=sampler_name,
        scheduler_name=scheduler_name,
        ideogram_mode=ideogram_mode,
        ideogram_unconditional_model_name=ideogram_unconditional_model_name,
        prompt_enhancement_enabled=prompt_enhancement_enabled,
        seed=seed,
        execution_seed=execution_seed,
        seed_extra=seed_extra,
        batch_size=batch_size,
        batch_count=batch_count,
        clip_skip=clip_skip,
        hires_enabled=hires_enabled,
        hires_scale=hires_scale,
        hires_steps=hires_steps,
        hires_denoise=hires_denoise,
        hires_upscale_method=hires_upscale_method,
        adetailer=adetailer,
        lora_activations=lora_activations,
        prompt_warnings=list(dict.fromkeys(prompt_warnings)),
        prompt_warning_codes=list(dict.fromkeys(prompt_warning_codes)),
        controlnet_units=controlnet_units,
        controlnet_warnings=controlnet_warnings,
        controlnet_warning_codes=controlnet_warning_codes,
        prompt_semantics=prompt_preprocess.prompt_semantics.to_payload(),
        negative_prompt_semantics=prompt_preprocess.negative_prompt_semantics.to_payload(),
        applied_defaults=applied_defaults,
        scheduler_control_mode=profile_entry.scheduler_control_mode,
        negative_prompt_mode=profile_entry.negative_prompt_mode,
        parameter_warnings=list(dict.fromkeys(parameter_warnings)),
        parameter_warning_codes=list(dict.fromkeys(parameter_warning_codes)),
    )
    ensure_request_supported(normalized)
    return normalized
