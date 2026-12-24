from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any

from rookieui.contracts.minimax_h3_image_assets import MINIMAX_H3_IMAGE_FILES
from rookieui.contracts.host_source_basis import (
    HOST_SOURCE_BASIS,
    WORKFLOW_TEMPLATE_DELTA_0_11_2_TO_0_11_6,
    WORKFLOW_TEMPLATE_0_11_31_DEFERRED_SURFACES,
    WORKFLOW_TEMPLATE_0_11_31_REFERENCE_ONLY_SURFACES,
    WORKFLOW_TEMPLATE_0_11_31_REMOVED_SURFACES,
    WORKFLOW_TEMPLATE_0_11_54_UNSUPPORTED_SURFACES,
)

MODEL_FAMILY_REGISTRY_CONTRACT_VERSION = "model-family-20260713-effective-parameters"
OFFICIAL_TEMPLATE_SOURCE_PACKAGE = "comfyui-workflow-templates"
OFFICIAL_TEMPLATE_SOURCE_VERSION = HOST_SOURCE_BASIS.core.workflow_templates_version
OFFICIAL_TEMPLATE_CORE_BLUEPRINT_DEFERRED_SURFACE_MARKERS: tuple[str, ...] = (
    "Image Inpainting (Qwen-image)",
    "Image Outpainting (Qwen-Image)",
    "Image to Layers(Qwen-Image-Layered)",
    "Image Upscale(Z-image-Turbo)",
    "Remove Background (BiRefNet)",
    "SAM3",
    "MoGe",
    "Mediapipe",
    "Lotus Depth",
    "Hunyuan3d",
    "Stable Audio",
    "ACE-Step",
    "Wan 2.2",
    "LTX-2.3",
    "Wan2.1 VACE",
    "VOID",
    "SDPose",
    "Gemini",
    "Character Replacement (SCAIL-2 Base)",
    "Character Replacement (SCAIL-2 Extend)",
    "Image Depth Estimation (Depth Anything 3)",
    "Video Depth Estimation (Depth Anything 3)",
    "Image Edit (Bernini-R)",
    "Video Edit (Bernini-R)",
    "Image to Gaussian Splat (TripoSplat)",
    "Text to Image (Anima Base 1.0)",
)
OFFICIAL_TEMPLATE_GALLERY_JSON_DEFERRED_SURFACE_MARKERS: tuple[str, ...] = (
    "api_ideogram_v4_t2i",
    "api_krea2_t2i",
    "api_krea2_style_reference",
    "api_google_gemini_omni_flash_i2v",
    "api_google_gemini_omni_flash_t2v",
    "api_google_gemini_omni_flash_video_edit",
    "api_happyhorse1_1_i2v",
    "api_happyhorse1_1_r2v",
    "api_happyhorse1_1_t2v",
    "api_nano_banana_2_lite_image_edit",
    "api_nano_banana_2_lite_t2i",
    "api_seedance2_0_mini_r2v",
    "api_seedance2_0_mini_t2v",
    "api_seedance2_0_r2v_4k",
)
OFFICIAL_TEMPLATE_GALLERY_JSON_REMOVED_MARKERS: tuple[str, ...] = (
    "api_ideogram_v3_t2i",
    "api_openai_sora_video",
    "api_stability_ai_audio_inpaint",
    "api_stability_ai_audio_to_audio",
    "api_stability_ai_i2i",
    "api_stability_ai_sd3.5_i2i",
    "api_stability_ai_sd3.5_t2i",
    "api_stability_ai_stable_image_ultra_t2i",
    "api_stability_ai_text_to_audio",
    "api_stability_upscale_fast",
)
OFFICIAL_TEMPLATE_0_11_54_UNSUPPORTED_SURFACE_MARKERS = (
    WORKFLOW_TEMPLATE_0_11_54_UNSUPPORTED_SURFACES
)
OFFICIAL_TEMPLATE_DEFERRED_SURFACE_MARKERS: tuple[str, ...] = (
    *OFFICIAL_TEMPLATE_CORE_BLUEPRINT_DEFERRED_SURFACE_MARKERS,
    *OFFICIAL_TEMPLATE_GALLERY_JSON_DEFERRED_SURFACE_MARKERS,
    *OFFICIAL_TEMPLATE_GALLERY_JSON_REMOVED_MARKERS,
    *WORKFLOW_TEMPLATE_DELTA_0_11_2_TO_0_11_6.deferred,
    *WORKFLOW_TEMPLATE_0_11_31_DEFERRED_SURFACES,
    *WORKFLOW_TEMPLATE_0_11_31_REMOVED_SURFACES,
    *WORKFLOW_TEMPLATE_0_11_31_REFERENCE_ONLY_SURFACES,
    "image_anima_lllite_any_control_to_image",
    "image_joyai_image_edit",
    "image_krea2_turbo_int8_image_style_reference",
    "image_mage_flow_edit_int8",
    "krea2_image_edit",
    "krea2_style_reference",
    "klein_4b_distilled",
    "klein_9b_distilled",
    "qwen_image_edit_multi_lora",
)


@dataclass(frozen=True)
class FamilyTemplateManifestEntry:
    id: str
    title: str
    translation_base_family: str
    public_base_family: str
    prompt_encoder: str
    default_width: int
    default_height: int
    default_steps: int
    default_cfg_scale: float
    default_sampler: str
    default_scheduler: str
    default_clip_skip: int
    supports_clip_skip: bool
    primary_model_category: str
    text_encoder_visible: bool
    shift_visible: bool
    default_shift: float | None
    flux_guidance_visible: bool
    default_flux_guidance: float | None
    prompt_enhancement_visible: bool
    default_prompt_enhancement_enabled: bool
    edit_megapixels_visible: bool
    default_edit_megapixels: float | None
    template_lora_visible: bool
    template_lora_override_allowed: bool
    official_template_lora_label: str
    default_template_lora_enabled: bool
    default_template_lora_strength: float
    default_template_lora_trigger_word: str
    template_lora_trigger_visible: bool
    support_tier: str
    compatibility_summary: str
    experimental: bool = False
    aliases: tuple[str, ...] = ()
    notes: tuple[str, ...] = field(default_factory=tuple)
    image_edit_profile: bool = False
    request_contract_surface: str = ""
    reference_input_mode: str = "none"
    max_direct_references: int = 0
    encoder_family: str = ""
    template_lora_chain_mode: str = "none"
    flow_kind: str = "txt2img"
    available_surface_flows: tuple[str, ...] = ("txt2img", "img2img")
    runtime_adapter_id: str = ""
    official_template_path: str = ""
    diffusion_model_hints: tuple[str, ...] = ()
    diffusion_model_priority_hints: tuple[tuple[str, ...], ...] = ()
    diffusion_model_deny_hints: tuple[str, ...] = ()
    text_encoder_hints: tuple[str, ...] = ()
    text_encoder_priority_hints: tuple[tuple[str, ...], ...] = ()
    text_encoder_sequence_priority_hints: tuple[tuple[tuple[str, ...], ...], ...] = ()
    aux_text_encoder_priority_hints: tuple[tuple[str, ...], ...] = ()
    template_lora_priority_hints: tuple[tuple[str, ...], ...] = ()
    vae_hints: tuple[str, ...] = ()
    vae_priority_hints: tuple[tuple[str, ...], ...] = ()
    vae_deny_hints: tuple[str, ...] = ()
    # File names of the profile's official template, looked for before any word hint.
    official_text_encoder_names: tuple[str, ...] = ()
    official_vae_names: tuple[str, ...] = ()
    ideogram_modes: tuple[str, ...] = ()
    default_ideogram_mode: str = ""
    scheduler_control_mode: str = "generic"
    negative_prompt_mode: str = "encoded"
    default_moss_slg_enabled: bool | None = None
    # Optional features a profile can combine with its own workflow. Empty means none, so a new
    # profile stays blocked until someone decides otherwise.
    supported_adjuncts: tuple[str, ...] = ()
    # ControlNet units the profile's own workflow takes at once. Zero means no limit of its own.
    controlnet_unit_limit: int = 0
    # The inventory folder an ADetailer unit's own model is loaded from. Empty: the unit cannot have one.
    adetailer_checkpoint_category: str = ""
    # The sizes the model is made for. A profile that raises max_dimension must not offer Hires or ADetailer.
    max_dimension: int = 2048
    dimension_step: int = 8
    max_area_megapixels: float = 0.0  # width x height in units of 1024 x 1024 pixels; 0 sets no area limit
    max_edit_megapixels: float = 8.0

    def to_registry_payload(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "translation_base_family": self.translation_base_family,
            "public_base_family": self.public_base_family,
            "prompt_encoder": self.prompt_encoder,
            "default_width": self.default_width,
            "default_height": self.default_height,
            "default_steps": self.default_steps,
            "default_cfg_scale": self.default_cfg_scale,
            "default_sampler": self.default_sampler,
            "default_scheduler": self.default_scheduler,
            "default_clip_skip": self.default_clip_skip,
            "supports_clip_skip": self.supports_clip_skip,
            "primary_model_category": self.primary_model_category,
            "text_encoder_visible": self.text_encoder_visible,
            "shift_visible": self.shift_visible,
            "default_shift": self.default_shift,
            "flux_guidance_visible": self.flux_guidance_visible,
            "default_flux_guidance": self.default_flux_guidance,
            "prompt_enhancement_visible": self.prompt_enhancement_visible,
            "default_prompt_enhancement_enabled": self.default_prompt_enhancement_enabled,
            "edit_megapixels_visible": self.edit_megapixels_visible,
            "default_edit_megapixels": self.default_edit_megapixels,
            "max_dimension": self.max_dimension,
            "dimension_step": self.dimension_step,
            "max_area_megapixels": self.max_area_megapixels,
            "max_edit_megapixels": self.max_edit_megapixels,
            "template_lora_visible": self.template_lora_visible,
            "template_lora_override_allowed": self.template_lora_override_allowed,
            "official_template_lora_label": self.official_template_lora_label,
            "default_template_lora_enabled": self.default_template_lora_enabled,
            "default_template_lora_strength": self.default_template_lora_strength,
            "default_template_lora_trigger_word": self.default_template_lora_trigger_word,
            "template_lora_trigger_visible": self.template_lora_trigger_visible,
            "support_tier": self.support_tier,
            "compatibility_summary": self.compatibility_summary,
            "experimental": self.experimental,
            "aliases": list(self.aliases),
            "notes": list(self.notes),
            "image_edit_profile": self.image_edit_profile,
            "request_contract_surface": self.request_contract_surface,
            "reference_input_mode": self.reference_input_mode,
            "max_direct_references": self.max_direct_references,
            "encoder_family": self.encoder_family,
            "template_lora_chain_mode": self.template_lora_chain_mode,
            "available_surface_flows": list(self.available_surface_flows),
            "ideogram_modes": list(self.ideogram_modes),
            "default_ideogram_mode": self.default_ideogram_mode,
            "scheduler_control_mode": self.scheduler_control_mode,
            "negative_prompt_mode": self.negative_prompt_mode,
            "default_moss_slg_enabled": self.default_moss_slg_enabled,
            "supported_adjuncts": list(self.supported_adjuncts),
            "controlnet_unit_limit": self.controlnet_unit_limit,
            "adetailer_checkpoint_category": self.adetailer_checkpoint_category,
        }

    def to_preset_payload(
        self,
        *,
        checkpoint_name: str,
        vae_name: str,
        text_encoder_name: str,
        template_lora_name: str,
    ) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": "SD1.5" if self.id == "sd15" else ("SDXL" if self.id == "sdxl" else self.title),
            "profile": self.id,
            "base_family": self.public_base_family,
            "checkpoint_name": checkpoint_name,
            "vae_name": vae_name,
            "text_encoder_name": text_encoder_name,
            "template_lora_name": template_lora_name,
            "template_lora_enabled": self.default_template_lora_enabled,
            "template_lora_strength": self.default_template_lora_strength,
            "template_lora_trigger_word": self.default_template_lora_trigger_word,
            "width": self.default_width,
            "height": self.default_height,
            "steps": self.default_steps,
            "cfg_scale": self.default_cfg_scale,
            "shift": self.default_shift,
            "flux_guidance": self.default_flux_guidance,
            "sampler_name": self.default_sampler,
            "scheduler_name": self.default_scheduler if self.scheduler_control_mode == "generic" else "",
            "clip_skip": self.default_clip_skip,
            "prompt_enhancement_enabled": self.default_prompt_enhancement_enabled,
            "edit_megapixels": self.default_edit_megapixels,
            "image_edit_profile": self.image_edit_profile,
            "request_contract_surface": self.request_contract_surface,
            "reference_input_mode": self.reference_input_mode,
            "max_direct_references": self.max_direct_references,
            "encoder_family": self.encoder_family,
            "template_lora_chain_mode": self.template_lora_chain_mode,
            "ideogram_mode": self.default_ideogram_mode,
            "scheduler_control_mode": self.scheduler_control_mode,
            "negative_prompt_mode": self.negative_prompt_mode,
            "moss_options": (
                {"slg_enabled": self.default_moss_slg_enabled}
                if self.default_moss_slg_enabled is not None else None
            ),
        }


def _parity_entry(
    *,
    id: str,
    title: str,
    translation_base_family: str,
    default_width: int,
    default_height: int,
    default_steps: int,
    default_cfg_scale: float,
    default_sampler: str,
    default_scheduler: str,
    default_clip_skip: int,
    supports_clip_skip: bool,
    compatibility_summary: str,
    notes: tuple[str, ...],
) -> FamilyTemplateManifestEntry:
    prompt_encoder = "clip_text_encode" if translation_base_family == "sd15" else "clip_text_encode_sdxl"
    return FamilyTemplateManifestEntry(
        id=id,
        title=title,
        translation_base_family=translation_base_family,
        public_base_family=translation_base_family,
        prompt_encoder=prompt_encoder,
        default_width=default_width,
        default_height=default_height,
        default_steps=default_steps,
        default_cfg_scale=default_cfg_scale,
        default_sampler=default_sampler,
        default_scheduler=default_scheduler,
        default_clip_skip=default_clip_skip,
        supports_clip_skip=supports_clip_skip,
        primary_model_category="checkpoints",
        text_encoder_visible=False,
        shift_visible=False,
        default_shift=None,
        flux_guidance_visible=False,
        default_flux_guidance=None,
        prompt_enhancement_visible=False,
        default_prompt_enhancement_enabled=False,
        edit_megapixels_visible=False,
        default_edit_megapixels=None,
        template_lora_visible=False,
        template_lora_override_allowed=False,
        official_template_lora_label="",
        default_template_lora_enabled=False,
        default_template_lora_strength=1.0,
        default_template_lora_trigger_word="",
        template_lora_trigger_visible=False,
        support_tier="parity",
        supported_adjuncts=("hires", "controlnet", "adetailer"),
        adetailer_checkpoint_category="checkpoints",
        compatibility_summary=compatibility_summary,
        notes=notes,
    )


def _template_entry(
    *,
    id: str,
    title: str,
    public_base_family: str,
    default_width: int,
    default_height: int,
    default_steps: int,
    default_cfg_scale: float,
    default_sampler: str,
    default_scheduler: str,
    compatibility_summary: str,
    aliases: tuple[str, ...] = (),
    notes: tuple[str, ...] = (),
    image_edit_profile: bool = False,
    request_contract_surface: str = "",
    reference_input_mode: str = "none",
    max_direct_references: int = 0,
    encoder_family: str = "",
    template_lora_chain_mode: str = "none",
    shift_visible: bool = False,
    default_shift: float | None = None,
    flux_guidance_visible: bool = False,
    default_flux_guidance: float | None = None,
    prompt_enhancement_visible: bool = False,
    default_prompt_enhancement_enabled: bool = False,
    edit_megapixels_visible: bool = False,
    default_edit_megapixels: float | None = None,
    template_lora_visible: bool = False,
    template_lora_override_allowed: bool = False,
    official_template_lora_label: str = "",
    default_template_lora_enabled: bool | None = None,
    default_template_lora_strength: float = 1.0,
    default_template_lora_trigger_word: str = "",
    template_lora_trigger_visible: bool = False,
    flow_kind: str = "txt2img",
    available_surface_flows: tuple[str, ...] = ("txt2img",),
    runtime_adapter_id: str = "",
    official_template_path: str = "",
    diffusion_model_hints: tuple[str, ...] = (),
    diffusion_model_priority_hints: tuple[tuple[str, ...], ...] = (),
    diffusion_model_deny_hints: tuple[str, ...] = (),
    text_encoder_hints: tuple[str, ...] = (),
    text_encoder_priority_hints: tuple[tuple[str, ...], ...] = (),
    text_encoder_sequence_priority_hints: tuple[tuple[tuple[str, ...], ...], ...] = (),
    aux_text_encoder_priority_hints: tuple[tuple[str, ...], ...] = (),
    template_lora_priority_hints: tuple[tuple[str, ...], ...] = (),
    vae_hints: tuple[str, ...] = (),
    vae_priority_hints: tuple[tuple[str, ...], ...] = (),
    vae_deny_hints: tuple[str, ...] = (),
    official_text_encoder_names: tuple[str, ...] = (),
    official_vae_names: tuple[str, ...] = (),
    ideogram_modes: tuple[str, ...] = (),
    default_ideogram_mode: str = "",
    scheduler_control_mode: str = "generic",
    negative_prompt_mode: str = "encoded",
    supported_adjuncts: tuple[str, ...] = (),
    controlnet_unit_limit: int = 0,
    adetailer_checkpoint_category: str = "",
    max_dimension: int = 2048,
    dimension_step: int = 8,
    max_area_megapixels: float = 0.0,
    max_edit_megapixels: float = 8.0,
) -> FamilyTemplateManifestEntry:
    return FamilyTemplateManifestEntry(
        id=id,
        title=title,
        translation_base_family="sdxl",
        public_base_family=public_base_family,
        prompt_encoder="clip_text_encode_sdxl",
        default_width=default_width,
        default_height=default_height,
        default_steps=default_steps,
        default_cfg_scale=default_cfg_scale,
        default_sampler=default_sampler,
        default_scheduler=default_scheduler,
        default_clip_skip=1,
        supports_clip_skip=False,
        primary_model_category="diffusion_models",
        text_encoder_visible=False,
        shift_visible=shift_visible,
        default_shift=default_shift,
        flux_guidance_visible=flux_guidance_visible,
        default_flux_guidance=default_flux_guidance,
        prompt_enhancement_visible=prompt_enhancement_visible,
        default_prompt_enhancement_enabled=default_prompt_enhancement_enabled,
        edit_megapixels_visible=edit_megapixels_visible,
        default_edit_megapixels=default_edit_megapixels,
        template_lora_visible=template_lora_visible,
        template_lora_override_allowed=template_lora_override_allowed,
        official_template_lora_label=official_template_lora_label,
        default_template_lora_enabled=(
            template_lora_visible
            if default_template_lora_enabled is None
            else default_template_lora_enabled
        ),
        default_template_lora_strength=default_template_lora_strength,
        default_template_lora_trigger_word=default_template_lora_trigger_word,
        template_lora_trigger_visible=template_lora_trigger_visible,
        support_tier="family-adapted",
        compatibility_summary=compatibility_summary,
        experimental=True,
        aliases=aliases,
        notes=notes,
        image_edit_profile=image_edit_profile,
        request_contract_surface=request_contract_surface,
        reference_input_mode=reference_input_mode,
        max_direct_references=max_direct_references,
        encoder_family=encoder_family,
        template_lora_chain_mode=template_lora_chain_mode,
        flow_kind=flow_kind,
        available_surface_flows=available_surface_flows,
        runtime_adapter_id=runtime_adapter_id,
        official_template_path=official_template_path,
        diffusion_model_hints=diffusion_model_hints,
        diffusion_model_priority_hints=diffusion_model_priority_hints,
        diffusion_model_deny_hints=diffusion_model_deny_hints,
        text_encoder_hints=text_encoder_hints,
        text_encoder_priority_hints=text_encoder_priority_hints,
        text_encoder_sequence_priority_hints=text_encoder_sequence_priority_hints,
        aux_text_encoder_priority_hints=aux_text_encoder_priority_hints,
        template_lora_priority_hints=template_lora_priority_hints,
        vae_hints=vae_hints,
        vae_priority_hints=vae_priority_hints,
        vae_deny_hints=vae_deny_hints,
        official_text_encoder_names=official_text_encoder_names,
        official_vae_names=official_vae_names,
        ideogram_modes=ideogram_modes,
        default_ideogram_mode=default_ideogram_mode,
        scheduler_control_mode=scheduler_control_mode,
        negative_prompt_mode=negative_prompt_mode,
        supported_adjuncts=supported_adjuncts,
        controlnet_unit_limit=controlnet_unit_limit,
        adetailer_checkpoint_category=adetailer_checkpoint_category,
        max_dimension=max_dimension,
        dimension_step=dimension_step,
        max_area_megapixels=max_area_megapixels,
        max_edit_megapixels=max_edit_megapixels,
    )


def _moss_entry(variant: str, *, slg_enabled: bool, tested_on: str) -> FamilyTemplateManifestEntry:
    profile = f"moss_image_{variant}"
    return replace(_template_entry(
        id=profile, title=f"MOSS-Image {variant.upper() if variant == 'sft' else 'Base'}",
        public_base_family="moss_image", default_width=1024, default_height=1024,
        default_steps=25, default_cfg_scale=2.5, default_sampler="er_sde", default_scheduler="simple",
        compatibility_summary="Native MOSS-Image text-to-image with its own generation encoder.",
        notes=(
            "Requires matching Base/SFT diffusion, Qwen3.5 9B generation encoder and FLUX.2 VAE.",
            "Prompt enhancement is off; authored text is sent directly to the native encoder.",
            "Apache-2.0: https://github.com/OpenMOSS/MOSS-Image/blob/main/LICENSE",
            "Img2Img, Hires, ControlNet, ADetailer and LoRA controls are unavailable in this profile.",
            f"Tested on ComfyUI {tested_on} with {profile}_int8_convrot, qwen3.5_9b_int8_convrot and flux2-vae. "
            "Other accepted files are untested.",
        ),
        runtime_adapter_id="moss_image",
        official_template_path=f"comfyui-workflow-templates-json==0.1.122:image_{profile}_t2i.json",
        diffusion_model_hints=(profile,),
        diffusion_model_priority_hints=((f"{profile}_int8_convrot.safetensors",), (f"{profile}_bf16.safetensors",)),
        text_encoder_hints=("qwen3.5_9b",),
        text_encoder_priority_hints=(("qwen3.5_9b_int8_convrot.safetensors",), ("qwen3.5_9b_bf16.safetensors",),
                                     ("qwen3.5_9b_w4a8_gptq.safetensors",)),
        vae_hints=("flux2-vae",),
        vae_priority_hints=(("flux2-vae_small.safetensors",), ("flux2-vae.safetensors",)),
    ), text_encoder_visible=True, default_moss_slg_enabled=slg_enabled)


_ALL_MANIFEST_ENTRIES: tuple[FamilyTemplateManifestEntry, ...] = (
    _parity_entry(
        id="sd15",
        title="Stable Diffusion 1.5",
        translation_base_family="sd15",
        default_width=512,
        default_height=512,
        default_steps=28,
        default_cfg_scale=7.0,
        default_sampler="euler_ancestral",
        default_scheduler="normal",
        default_clip_skip=1,
        supports_clip_skip=True,
        compatibility_summary="Primary A1111 parity baseline for classic Stable Diffusion checkpoints.",
        notes=(
            "Primary A1111 baseline for classic Stable Diffusion checkpoints.",
            "Uses standard CLIP text encoding and optional clip-skip projection.",
        ),
    ),
    _parity_entry(
        id="sdxl",
        title="Stable Diffusion XL",
        translation_base_family="sdxl",
        default_width=1024,
        default_height=1024,
        default_steps=28,
        default_cfg_scale=7.0,
        default_sampler="dpmpp_2m",
        default_scheduler="karras",
        default_clip_skip=1,
        supports_clip_skip=False,
        compatibility_summary="Primary SDXL parity baseline with dual-text-encoder semantics.",
        notes=(
            "Uses SDXL dual-text-encoder semantics through CLIPTextEncodeSDXL.",
            "Acts as the baseline for SDXL-derived families in RookieUI parity lanes.",
        ),
    ),
    _parity_entry(
        id="pony",
        title="Pony",
        translation_base_family="sdxl",
        default_width=1024,
        default_height=1024,
        default_steps=28,
        default_cfg_scale=7.0,
        default_sampler="dpmpp_2m",
        default_scheduler="karras",
        default_clip_skip=1,
        supports_clip_skip=False,
        compatibility_summary="SDXL-derived parity lane with preserved Pony-facing defaults.",
        notes=("SDXL-derived parity lane with community-oriented defaults preserved as SDXL translation.",),
    ),
    _parity_entry(
        id="illustrious",
        title="Illustrious",
        translation_base_family="sdxl",
        default_width=1024,
        default_height=1024,
        default_steps=28,
        default_cfg_scale=7.0,
        default_sampler="dpmpp_2m",
        default_scheduler="karras",
        default_clip_skip=1,
        supports_clip_skip=False,
        compatibility_summary="SDXL-derived parity lane retained as an explicit profile.",
        notes=("SDXL-derived parity lane retained as an explicit profile for A1111-style UX.",),
    ),
    _parity_entry(
        id="noob",
        title="Noob",
        translation_base_family="sdxl",
        default_width=1024,
        default_height=1024,
        default_steps=28,
        default_cfg_scale=7.0,
        default_sampler="dpmpp_2m",
        default_scheduler="karras",
        default_clip_skip=1,
        supports_clip_skip=False,
        compatibility_summary="SDXL-derived parity lane retained for rookie-safe defaults.",
        notes=("SDXL-derived parity lane retained as an explicit profile for rookie-safe defaults.",),
    ),
    _template_entry(
        id="anima",
        supported_adjuncts=("hires", "adetailer"),
        title="Anima",
        public_base_family="anima",
        default_width=1024,
        default_height=1024,
        default_steps=30,
        default_cfg_scale=4.0,
        default_sampler="er_sde",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Anima template preset routed through the non-SD template seam.",
        aliases=("anima preview3",),
        notes=(
            "Matches the official Anima text-to-image template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_06b pairing.",
        ),
        runtime_adapter_id="anima",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Anima).json",
        diffusion_model_hints=("anima",),
        diffusion_model_priority_hints=(("anima",),),
        official_text_encoder_names=("qwen_3_06b_base.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("anima",),
        text_encoder_priority_hints=(("qwen_3_06b",), ("qwen3_06b",), ("anima",)),
        vae_hints=("anima",),
        vae_priority_hints=(("qwen_image", "vae"), ("qwen", "image", "vae"), ("anima", "vae"), ("anima",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="chroma",
        title="Chroma",
        public_base_family="chroma",
        default_width=1024,
        default_height=1024,
        default_steps=26,
        default_cfg_scale=3.5,
        default_sampler="euler",
        default_scheduler="beta",
        compatibility_summary="Official ComfyUI Chroma template preset routed through the non-SD template seam.",
        aliases=("chroma1",),
        notes=(
            "Matches the official Chroma text-to-image template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed T5 encoder pairing.",
        ),
        shift_visible=True,
        default_shift=1.0,
        runtime_adapter_id="chroma",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_chroma_text_to_image.json",
        diffusion_model_hints=("chroma",),
        diffusion_model_priority_hints=(("chroma1",), ("chroma",)),
        official_text_encoder_names=("t5xxl_fp8_e4m3fn_scaled.safetensors",),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("t5xxl", "t5v1_1_xxl", "chroma"),
        text_encoder_priority_hints=(("t5xxl", "fp8"), ("t5xxl",), ("t5v1_1_xxl",), ("chroma",)),
        vae_hints=("chroma",),
        vae_priority_hints=(("ae",), ("chroma",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="ernie_image",
        title="ERNIE-Image",
        public_base_family="ernie_image",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=4.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI ERNIE-Image template preset on the current non-SD translation seam.",
        aliases=("ernie-image", "ernie image"),
        notes=(
            "Matches the official ERNIE-Image template defaults.",
            "Text Encoder selector stays hidden because the official template owns both the Ministral and prompt-enhancer pairing.",
        ),
        prompt_enhancement_visible=True,
        default_prompt_enhancement_enabled=True,
        runtime_adapter_id="ernie",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Ernie Image).json",
        diffusion_model_hints=("ernie", "image"),
        diffusion_model_priority_hints=(("ernie", "image"), ("ernie",)),
        official_text_encoder_names=("ministral-3-3b.safetensors",),
        official_vae_names=("flux2-vae.safetensors",),
        text_encoder_hints=("ernie", "ministral", "3_3b", "ministral3"),
        text_encoder_priority_hints=(("ministral3_3b",), ("ministral_3_3b",), ("ministral", "3", "3b"), ("ernie",)),
        aux_text_encoder_priority_hints=(("ernie", "prompt", "enhancer"), ("prompt", "enhancer")),
        vae_hints=("ernie", "flux2"),
        vae_priority_hints=(("flux2", "vae"), ("ernie", "vae"), ("ernie",)),
        vae_deny_hints=("qwen",),
    ),
    _template_entry(
        id="ernie_image_turbo",
        title="ERNIE-Image Turbo",
        public_base_family="ernie_image",
        default_width=1024,
        default_height=1024,
        default_steps=8,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI ERNIE-Image Turbo template preset on the current non-SD translation seam.",
        aliases=("ernie-image-turbo", "ernie image turbo"),
        notes=(
            "Matches the official ERNIE-Image Turbo template defaults.",
            "Text Encoder selector stays hidden because the official template owns both the Ministral and prompt-enhancer pairing.",
        ),
        prompt_enhancement_visible=True,
        default_prompt_enhancement_enabled=True,
        negative_prompt_mode="zeroed",
        runtime_adapter_id="ernie",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Ernie Image Turbo).json",
        diffusion_model_hints=("ernie", "turbo"),
        diffusion_model_priority_hints=(("ernie", "image", "turbo"), ("ernie", "turbo"), ("ernie",)),
        official_text_encoder_names=("ministral-3-3b.safetensors",),
        official_vae_names=("flux2-vae.safetensors",),
        text_encoder_hints=("ernie", "ministral", "3_3b", "ministral3"),
        text_encoder_priority_hints=(("ministral3_3b",), ("ministral_3_3b",), ("ministral", "3", "3b"), ("ernie",)),
        aux_text_encoder_priority_hints=(("ernie", "prompt", "enhancer"), ("prompt", "enhancer")),
        vae_hints=("ernie", "flux2"),
        vae_priority_hints=(("flux2", "vae"), ("ernie", "vae"), ("ernie",)),
        vae_deny_hints=("qwen",),
    ),
    _template_entry(
        id="flux",
        title="Flux.1 Dev FP8",
        public_base_family="flux",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Flux.1 Dev FP8 template preset on the current non-SD translation seam.",
        aliases=("flux.1 dev fp8", "flux-1 dev fp8", "flux1 dev fp8"),
        notes=(
            "Matches the official Flux.1 Dev FP8 template defaults.",
            "Text Encoder selector stays hidden because the official template owns the dual-encoder bundle.",
            "No Template LoRA is chosen by default; one picked by hand and switched on is applied.",
        ),
        template_lora_visible=True,
        template_lora_override_allowed=True,
        # CRITICAL: Flux.1 has no official Template LoRA here. The Flux.2 Turbo LoRA named before is another family's
        # model; naming a label or hints again would apply it to Flux.1 pictures without being asked.
        default_template_lora_enabled=False,
        negative_prompt_mode="zeroed",
        runtime_adapter_id="flux",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Flux.1 Dev).json",
        diffusion_model_hints=("flux",),
        diffusion_model_priority_hints=(("flux1", "dev"), ("flux1",), ("flux", "dev"), ("flux",)),
        official_text_encoder_names=("clip_l.safetensors", "t5xxl_fp16.safetensors"),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("clip_l", "t5xxl"),
        text_encoder_priority_hints=(("clip_l",), ("clip-l",), ("t5xxl",), ("flux",)),
        text_encoder_sequence_priority_hints=((("clip_l",), ("t5xxl", "fp16")), (("clip_l",), ("t5xxl",))),
        vae_hints=("flux",),
        vae_priority_hints=(("ae",), ("flux", "vae"), ("flux",)),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="flux_krea_dev",
        title="Flux.1 Krea Dev",
        public_base_family="flux",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Flux.1 Krea Dev template preset on the current non-SD translation seam.",
        aliases=("flux.1 krea dev", "flux krea dev", "flux1 krea"),
        notes=(
            "Matches the official Flux.1 Krea Dev template defaults.",
            "Text Encoder selector stays hidden because the official template owns the clip_l/t5xxl pair.",
            "Krea does not use the Flux.2 Turbo template LoRA.",
        ),
        negative_prompt_mode="zeroed",
        runtime_adapter_id="flux",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Flux.1 Krea Dev).json",
        diffusion_model_hints=("flux", "krea"),
        diffusion_model_priority_hints=(("flux1", "krea", "dev"), ("flux", "krea", "dev"), ("krea", "dev")),
        diffusion_model_deny_hints=("kontext", "flux2", "flux_2", "lora", "turbo"),
        official_text_encoder_names=("clip_l.safetensors", "t5xxl_fp16.safetensors"),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("clip_l", "t5xxl"),
        text_encoder_priority_hints=(("clip_l",), ("clip-l",), ("t5xxl",), ("flux",)),
        text_encoder_sequence_priority_hints=((("clip_l",), ("t5xxl", "fp16")), (("clip_l",), ("t5xxl",))),
        vae_hints=("flux",),
        vae_priority_hints=(("ae",), ("flux", "vae"), ("flux",)),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="flux2_dev",
        title="Flux.2 Dev",
        public_base_family="flux2",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="beta",
        compatibility_summary="Official ComfyUI Flux.2 Dev txt2img template preset on the dedicated Flux2 sampler seam.",
        aliases=("flux.2 dev", "flux2 dev", "flux 2 dev"),
        notes=(
            "Matches the official Flux.2 Dev txt2img template defaults.",
            "Text Encoder selector stays hidden because the official template owns the mistral_3_small_flux2 pairing.",
            "Template LoRA stays explicit and defaults to the official Flux.2 Turbo LoRA.",
        ),
        flux_guidance_visible=True,
        default_flux_guidance=4.0,
        template_lora_visible=True,
        template_lora_override_allowed=True,
        official_template_lora_label="Flux_2-Turbo-LoRA_comfyui.safetensors",
        default_template_lora_enabled=False,
        default_template_lora_strength=1.0,
        scheduler_control_mode="flux2",
        negative_prompt_mode="unused",
        runtime_adapter_id="flux2_dev",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Flux.2 Dev).json",
        diffusion_model_hints=("flux2", "dev"),
        diffusion_model_priority_hints=(("flux2", "dev", "fp8mixed"), ("flux", "2", "dev"), ("flux2", "dev")),
        diffusion_model_deny_hints=("klein", "image", "edit", "kontext"),
        official_text_encoder_names=("mistral_3_small_flux2_bf16.safetensors",),
        official_vae_names=("full_encoder_small_decoder.safetensors", "flux2-vae.safetensors"),
        text_encoder_hints=("mistral", "flux2"),
        text_encoder_priority_hints=(("mistral", "3", "small", "flux2"), ("mistral", "flux2"), ("mistral",)),
        template_lora_priority_hints=(
            ("flux", "2", "turbo", "lora", "comfyui"),
            ("flux_2", "turbo", "lora", "comfyui"),
        ),
        vae_hints=("full_encoder_small_decoder", "flux2"),
        vae_priority_hints=(("full", "encoder", "small", "decoder"), ("flux2", "vae"), ("encoder", "decoder")),
    ),
    _template_entry(
        id="ideogram4",
        title="Ideogram v4",
        public_base_family="ideogram4",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=7.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Ideogram v4 local text-to-image template preset on the current non-SD translation seam.",
        aliases=("ideogram", "ideogram v4", "ideogram4"),
        notes=(
            "Matches the official local Ideogram v4 text-to-image template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen3vl_8b pairing.",
            "The required unconditional Ideogram model is a hidden official graph asset, not a separate RookieUI selector.",
            "API-provider Ideogram remains unsupported.",
        ),
        scheduler_control_mode="ideogram4",
        negative_prompt_mode="zeroed",
        runtime_adapter_id="ideogram4",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Ideogram v4).json",
        diffusion_model_hints=("ideogram4", "ideogram"),
        diffusion_model_priority_hints=(("ideogram4", "fp8", "scaled"), ("ideogram4",), ("ideogram",)),
        diffusion_model_deny_hints=("unconditional",),
        official_text_encoder_names=("qwen3vl_8b_fp8_scaled.safetensors",),
        official_vae_names=("flux2-vae.safetensors",),
        text_encoder_hints=("ideogram4",),
        text_encoder_priority_hints=(("qwen3vl", "8b"), ("qwen3vl_8b",), ("qwen", "3", "vl", "8b")),
        vae_hints=("flux2",),
        vae_priority_hints=(("flux2", "vae"), ("flux", "2", "vae")),
        vae_deny_hints=("qwen",),
        ideogram_modes=("quality", "default", "turbo"),
        default_ideogram_mode="default",
    ),
    _template_entry(
        id="krea2_turbo",
        title="Krea-2 Turbo",
        public_base_family="krea2",
        default_width=1024,
        default_height=1024,
        default_steps=8,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Krea-2 Turbo local text-to-image template preset on the current non-SD translation seam.",
        aliases=("krea2", "krea 2", "krea-2", "krea2 turbo", "krea-2 turbo"),
        notes=(
            "Matches the official local Krea-2 Turbo text-to-image template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen3vl_4b pairing.",
            "Template LoRA remains optional and is only applied when resolved from host inventory or user selection.",
            "API-provider and style-reference Krea workflows remain unsupported.",
        ),
        template_lora_visible=True,
        template_lora_override_allowed=True,
        official_template_lora_label="krea2_darkbrush.safetensors",
        default_template_lora_enabled=False,
        default_template_lora_strength=0.8,
        default_template_lora_trigger_word="monochrome ink wash style",
        template_lora_trigger_visible=True,
        prompt_enhancement_visible=True,
        default_prompt_enhancement_enabled=True,
        negative_prompt_mode="zeroed",
        runtime_adapter_id="krea2_turbo",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_krea2_turbo_t2i.json",
        diffusion_model_hints=("krea2", "krea", "turbo"),
        diffusion_model_priority_hints=(("krea2", "turbo", "fp8", "scaled"), ("krea2", "turbo"), ("krea2",)),
        official_text_encoder_names=("qwen3vl_4b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("krea2",),
        text_encoder_priority_hints=(("qwen3vl", "4b"), ("qwen3vl_4b",), ("qwen", "3", "vl", "4b")),
        # Only names of the official LoRA: a folder name alone once filled the field with an unrelated LoRA.
        template_lora_priority_hints=(("krea2", "darkbrush"), ("krea", "darkbrush")),
        vae_priority_hints=(("qwen", "image", "vae"), ("qwen_image", "vae")),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="klein_4b_distilled",
        title="Flux.2 4B Distilled Klein",
        public_base_family="klein",
        default_width=1024,
        default_height=1024,
        default_steps=4,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="beta",
        compatibility_summary="Official ComfyUI Flux.2 4B Distilled Klein template preset on the current non-SD translation seam.",
        aliases=("flux.2 4b distilled klein", "klein 4b distilled"),
        notes=(
            "Matches the official Flux.2 4B Distilled Klein template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_4b pairing.",
        ),
        scheduler_control_mode="flux2",
        negative_prompt_mode="zeroed",
        runtime_adapter_id="klein_distilled",
        official_template_path="reference/workflow_templates/Flux.2 4B Distilled Klein.json",
        diffusion_model_hints=("klein", "4b"),
        diffusion_model_priority_hints=(("flux", "2", "klein", "4b"), ("klein", "4b")),
        diffusion_model_deny_hints=("base", "9b"),
        official_text_encoder_names=("qwen_3_4b.safetensors",),
        official_vae_names=("flux2-vae.safetensors",),
        text_encoder_hints=("klein",),
        text_encoder_priority_hints=(("qwen_3_4b",), ("qwen3_4b",), ("klein", "4b"), ("klein",)),
        vae_hints=("flux2", "klein"),
        vae_priority_hints=(("flux2", "vae"), ("klein", "4b"), ("flux2",)),
    ),
    _template_entry(
        id="klein_4b",
        title="Flux.2 4B Klein",
        public_base_family="klein",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=5.0,
        default_sampler="euler",
        default_scheduler="beta",
        compatibility_summary="Official ComfyUI Flux.2 4B Klein template preset on the current non-SD translation seam.",
        aliases=("klein", "flux.2", "flux2", "flux.2 4b klein", "klein 4b"),
        notes=(
            "Matches the official Flux.2 4B Klein template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_4b pairing.",
        ),
        scheduler_control_mode="flux2",
        runtime_adapter_id="klein",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_flux2_klein_text_to_image.json",
        diffusion_model_hints=("klein", "4b"),
        diffusion_model_priority_hints=(("klein", "base", "4b"), ("flux", "2", "klein", "base", "4b"), ("klein", "4b")),
        diffusion_model_deny_hints=("distill", "distilled", "9b"),
        official_text_encoder_names=("qwen_3_4b.safetensors",),
        official_vae_names=("flux2-vae.safetensors",),
        text_encoder_hints=("klein",),
        text_encoder_priority_hints=(("qwen_3_4b",), ("qwen3_4b",), ("klein", "4b"), ("klein",)),
        vae_hints=("flux2", "klein"),
        vae_priority_hints=(("flux2", "vae"), ("klein", "4b"), ("flux2",)),
    ),
    _template_entry(
        id="klein_9b_distilled",
        title="Flux.2 9B Distilled Klein",
        public_base_family="klein",
        default_width=1024,
        default_height=1024,
        default_steps=4,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="beta",
        compatibility_summary="Official ComfyUI Flux.2 9B Distilled Klein template preset on the current non-SD translation seam.",
        aliases=("flux.2 9b distilled klein", "klein 9b distilled"),
        notes=(
            "Matches the official Flux.2 9B Distilled Klein template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_8b pairing.",
        ),
        scheduler_control_mode="flux2",
        negative_prompt_mode="zeroed",
        runtime_adapter_id="klein_distilled",
        official_template_path="reference/workflow_templates/Flux.2 9B Distilled Klein.json",
        diffusion_model_hints=("klein", "9b"),
        diffusion_model_priority_hints=(("flux", "2", "klein", "9b"), ("klein", "9b")),
        diffusion_model_deny_hints=("base", "4b"),
        official_text_encoder_names=("qwen_3_8b_fp8mixed.safetensors",),
        official_vae_names=("full_encoder_small_decoder.safetensors", "flux2-vae.safetensors"),
        text_encoder_hints=("klein",),
        text_encoder_priority_hints=(("qwen_3_8b",), ("qwen3_8b",), ("klein", "9b"), ("klein",)),
        vae_hints=("full_encoder_small_decoder", "flux2", "klein"),
        vae_priority_hints=(("full", "encoder", "small", "decoder"), ("flux2", "vae"), ("klein", "9b"), ("encoder", "decoder")),
    ),
    _template_entry(
        id="klein_9b",
        title="Flux.2 9B Klein",
        public_base_family="klein",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=5.0,
        default_sampler="euler",
        default_scheduler="beta",
        compatibility_summary="Official ComfyUI Flux.2 9B Klein template preset on the current non-SD translation seam.",
        aliases=("flux.2 9b klein", "klein 9b"),
        notes=(
            "Matches the official Flux.2 9B Klein template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_8b pairing.",
        ),
        scheduler_control_mode="flux2",
        runtime_adapter_id="klein",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_flux2_text_to_image_9b.json",
        diffusion_model_hints=("klein", "9b"),
        diffusion_model_priority_hints=(("klein", "base", "9b"), ("flux", "2", "klein", "base", "9b"), ("klein", "9b")),
        diffusion_model_deny_hints=("distill", "distilled", "4b"),
        official_text_encoder_names=("qwen_3_8b_fp8mixed.safetensors",),
        official_vae_names=("full_encoder_small_decoder.safetensors", "flux2-vae.safetensors"),
        text_encoder_hints=("klein",),
        text_encoder_priority_hints=(("qwen_3_8b",), ("qwen3_8b",), ("klein", "9b"), ("klein",)),
        vae_hints=("full_encoder_small_decoder", "flux2", "klein"),
        vae_priority_hints=(("full", "encoder", "small", "decoder"), ("flux2", "vae"), ("klein", "9b"), ("encoder", "decoder")),
    ),
    _template_entry(
        id="hidream_i1_dev_fp8",
        supported_adjuncts=("hires", "adetailer"),
        title="HiDream i1 Dev FP8",
        public_base_family="hidream",
        default_width=1024,
        default_height=1024,
        default_steps=28,
        default_cfg_scale=1.0,
        default_sampler="lcm",
        default_scheduler="normal",
        compatibility_summary="Official ComfyUI HiDream i1 Dev FP8 template preset on the current non-SD translation seam.",
        aliases=("hidream i1 dev fp8",),
        notes=(
            "Matches the official HiDream i1 Dev FP8 template defaults.",
            "Text Encoder selector stays hidden because the official template owns the four-encoder bundle.",
        ),
        shift_visible=True,
        default_shift=6.0,
        runtime_adapter_id="hidream",
        official_template_path="comfyui-workflow-templates-json==0.1.66:hidream_i1_dev.json",
        diffusion_model_hints=("hidream", "dev"),
        diffusion_model_priority_hints=(("hidream", "dev", "fp8"), ("hidream", "i1", "dev"), ("hidream", "dev")),
        official_text_encoder_names=("clip_l_hidream.safetensors", "clip_g_hidream.safetensors", "t5xxl_fp8_e4m3fn_scaled.safetensors",
            "llama_3.1_8b_instruct_fp8_scaled.safetensors"),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("hidream",),
        text_encoder_priority_hints=(("clip_l_hidream",), ("hidream", "clip"), ("hidream",), ("llama",), ("t5xxl",)),
        text_encoder_sequence_priority_hints=(
            (("clip_l_hidream",), ("clip_g_hidream",), ("t5xxl", "fp8"), ("llama", "8b", "instruct")),
        ),
        vae_hints=("hidream",),
        vae_priority_hints=(("ae",), ("hidream",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="hidream_i1_fast",
        supported_adjuncts=("hires", "adetailer"),
        title="HiDream i1 fast",
        public_base_family="hidream",
        default_width=1024,
        default_height=1024,
        default_steps=16,
        default_cfg_scale=1.0,
        default_sampler="lcm",
        default_scheduler="normal",
        compatibility_summary="Official ComfyUI HiDream i1 fast template preset on the current non-SD translation seam.",
        aliases=("hidream i1 fast",),
        notes=(
            "Matches the official HiDream i1 fast template defaults.",
            "Text Encoder selector stays hidden because the official template owns the four-encoder bundle.",
        ),
        shift_visible=True,
        default_shift=3.0,
        runtime_adapter_id="hidream",
        official_template_path="comfyui-workflow-templates-json==0.1.66:hidream_i1_fast.json",
        diffusion_model_hints=("hidream", "fast"),
        diffusion_model_priority_hints=(("hidream", "fast"), ("hidream", "i1", "fast")),
        official_text_encoder_names=("clip_l_hidream.safetensors", "clip_g_hidream.safetensors", "t5xxl_fp8_e4m3fn_scaled.safetensors",
            "llama_3.1_8b_instruct_fp8_scaled.safetensors"),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("hidream",),
        text_encoder_priority_hints=(("clip_l_hidream",), ("hidream", "clip"), ("hidream",), ("llama",), ("t5xxl",)),
        text_encoder_sequence_priority_hints=(
            (("clip_l_hidream",), ("clip_g_hidream",), ("t5xxl", "fp8"), ("llama", "8b", "instruct")),
        ),
        vae_hints=("hidream",),
        vae_priority_hints=(("ae",), ("hidream",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="hidream_i1_full",
        supported_adjuncts=("hires", "adetailer"),
        title="HiDream i1 full",
        public_base_family="hidream",
        default_width=1024,
        default_height=1024,
        default_steps=50,
        default_cfg_scale=5.0,
        default_sampler="uni_pc",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI HiDream i1 full template preset on the current non-SD translation seam.",
        aliases=("hidream", "hidream i1", "hidream i1 full"),
        notes=(
            "Matches the official HiDream i1 full template defaults.",
            "Text Encoder selector stays hidden because the official template owns the four-encoder bundle.",
        ),
        shift_visible=True,
        default_shift=3.0,
        runtime_adapter_id="hidream",
        official_template_path="comfyui-workflow-templates-json==0.1.66:hidream_i1_full.json",
        diffusion_model_hints=("hidream", "full"),
        diffusion_model_priority_hints=(("hidream", "full"), ("hidream", "i1", "full"), ("hidream", "i1")),
        official_text_encoder_names=("clip_l_hidream.safetensors", "clip_g_hidream.safetensors", "t5xxl_fp8_e4m3fn_scaled.safetensors",
            "llama_3.1_8b_instruct_fp8_scaled.safetensors"),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("hidream",),
        text_encoder_priority_hints=(("clip_l_hidream",), ("hidream", "clip"), ("hidream",), ("llama",), ("t5xxl",)),
        text_encoder_sequence_priority_hints=(
            (("clip_l_hidream",), ("clip_g_hidream",), ("t5xxl", "fp8"), ("llama", "8b", "instruct")),
        ),
        vae_hints=("hidream",),
        vae_priority_hints=(("ae",), ("hidream",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="longcat_image",
        title="Longcat BF16",
        public_base_family="longcat_image",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=4.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Longcat BF16 template preset on the current non-SD translation seam.",
        aliases=("longcat", "longcat image"),
        notes=(
            "Matches the official Longcat BF16 template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_2.5_vl pairing.",
        ),
        flux_guidance_visible=True,
        default_flux_guidance=4.0,
        runtime_adapter_id="longcat",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_longcat_text_to_image.json",
        diffusion_model_hints=("longcat",),
        diffusion_model_priority_hints=(("longcat",),),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("longcat", "qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("longcat",), ("qwen_2.5_vl",), ("qwen2.5-vl",)),
        vae_hints=("longcat",),
        vae_priority_hints=(("ae",), ("longcat",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2", "video", "avatar"),
    ),
    _moss_entry("base", slg_enabled=True, tested_on="0.42 and 0.46"),
    _moss_entry("sft", slg_enabled=False, tested_on="0.42"),
    _template_entry(
        id="qwen_image_21",
        title="Qwen-Image 2.1",
        public_base_family="qwen_image_21",
        default_width=1024,
        default_height=1024,
        default_steps=25,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Native Qwen-Image 2.1 text-to-image with its own encoder and VAE.",
        aliases=("qwen-image 2.1", "qwen image 2.1"),
        notes=(
            "Requires the Qwen Image 2.1 diffusion model, Qwen3-VL 8B encoder and 2.1 VAE from the official Comfy-Org model card.",
            "Uses the Qwen Research License; review the license before use: https://github.com/QwenLM/Qwen-Image-2.1/blob/fb7ae1d1f9611cd91524d03c53c5246b36ac8577/LICENSE",
            # Notes state what ran, with its version and files. Never write what is still to be tested:
            # nobody comes back to remove it.
            "Tested on ComfyUI 0.37 with qwen_image_2.1_int8_convrot, qwen3vl_8b_int8_convrot and qwen_image_2.1_vae_bf16. Other accepted files are untested.",
            "At default CFG 1 the negative text is encoded but does not affect sampling; raise CFG to use it.",
        ),
        runtime_adapter_id="qwen_image_21",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_qwen_image_2_1_t2i.json",
        diffusion_model_hints=("qwen_image_2.1",),
        diffusion_model_priority_hints=(("qwen_image_2.1_int8_convrot.safetensors",), ("qwen_image_2.1_bf16.safetensors",)),
        text_encoder_hints=("qwen3vl_8b",),
        text_encoder_priority_hints=(("qwen3vl_8b_int8_convrot.safetensors",), ("qwen3vl_8b_bf16.safetensors",), ("qwen3vl_8b_w4a8.safetensors",)),
        vae_hints=("qwen_image_2.1_vae_bf16.safetensors",),
        vae_priority_hints=(("qwen_image_2.1_vae_bf16.safetensors",),),
    ),
    _template_entry(
        id="qwen_image",
        title="Qwen-Image 2512",
        public_base_family="qwen_image",
        default_width=1328,
        default_height=1328,
        default_steps=50,
        default_cfg_scale=4.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Qwen-Image 2512 template preset on the current non-SD translation seam.",
        aliases=("qwen image", "qwen-image 2512", "qwen image 2512"),
        notes=(
            "Matches the official Qwen-Image 2512 template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_2.5_vl pairing.",
            "Template LoRA stays explicit and defaults to the official 4-step Lightning LoRA, but may be overridden with truthful drift messaging.",
        ),
        shift_visible=True,
        default_shift=3.1,
        template_lora_visible=True,
        template_lora_override_allowed=True,
        official_template_lora_label="Qwen-Image-2512-Lightning-4steps-V1.0-fp32.safetensors",
        negative_prompt_mode="zeroed",
        runtime_adapter_id="qwen_image",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Qwen-Image 2512).json",
        diffusion_model_hints=("qwen_image_2512", "qwen-image-2512"),
        diffusion_model_priority_hints=(
            ("qwen", "image", "2512", "fp8", "e4m3fn"),
            ("qwen_image_2512", "fp8", "e4m3fn"),
            ("qwen", "image", "2512", "fp8"),
            ("qwen", "image", "2512"),
        ),
        diffusion_model_deny_hints=("lightning", "lora", "2step", "4step", "8step", "distill", "distilled"),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("qwen_2.5_vl",), ("qwen2.5-vl",), ("qwen", "image")),
        template_lora_priority_hints=(
            ("qwen", "image", "2512", "lightning", "4steps"),
            ("qwen", "image", "2512", "lora", "4steps"),
            ("qwen", "image", "2512", "lightning"),
        ),
        vae_hints=("qwen", "qwen-image", "qwen_image"),
        vae_priority_hints=(("qwen", "vae"), ("qwen", "image"), ("qwen",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="qwen_image_21_edit",
        title="Qwen-Image 2.1 Edit",
        public_base_family="qwen_image_21",
        default_width=1024,
        default_height=1024,
        default_steps=25,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Native Qwen-Image 2.1 editing with one to ten ordered references.",
        aliases=("qwen-image 2.1 edit", "qwen image 2.1 edit"),
        notes=(
            "Accepts one to ten ordered references; image 1 is the edit target and determines reference-size output.",
            "Background removal is an editable instruction preset using the same model and graph.",
            "Uses the Qwen Research License: https://github.com/QwenLM/Qwen-Image-2.1/blob/fb7ae1d1f9611cd91524d03c53c5246b36ac8577/LICENSE",
            "Tested on ComfyUI 0.37 with qwen_image_2.1_int8_convrot, qwen3vl_8b_int8_convrot and qwen_image_2.1_vae_bf16: one, two and ten references, a custom size and background removal. Other accepted files are untested.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="multi",
        max_direct_references=10,
        encoder_family="qwen_image_21",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="qwen_image_21_edit",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_qwen_image_2_1_image_edit.json",
        diffusion_model_hints=("qwen_image_2.1",),
        diffusion_model_priority_hints=(("qwen_image_2.1_int8_convrot.safetensors",), ("qwen_image_2.1_bf16.safetensors",)),
        text_encoder_hints=("qwen3vl_8b",),
        text_encoder_priority_hints=(("qwen3vl_8b_int8_convrot.safetensors",), ("qwen3vl_8b_bf16.safetensors",), ("qwen3vl_8b_w4a8.safetensors",)),
        vae_hints=("qwen_image_2.1_vae_bf16.safetensors",),
        vae_priority_hints=(("qwen_image_2.1_vae_bf16.safetensors",),),
    ),
    _template_entry(
        id="minimax_h3_image",
        title="MiniMax H3-Image",
        public_base_family="minimax_h3_image",
        default_width=2048,
        default_height=2048,
        default_steps=6,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Native MiniMax H3-Image text to image, as the official template builds it.",
        aliases=("minimax h3-image", "h3-image"),
        notes=(
            "MiniMax-H3-Image community licence: it does not cover use in the EU, the UK, South Korea or the USA; "
            "read it before use: https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/LICENSE",
            "The official template works at 16 MP and gives about 4 to 20 MP as the useful range; "
            "the default here is 2048 x 2048.",
            "The prompt is sent as typed; the official prompt enhancer is not included.",
            "Tested on ComfyUI 0.49 with minimax_h3_image_pruned_int8_convrot, qwen3vl_32b_minimax_h3_int8_convrot and "
            "minimax_h3_image_vae_fp16: 2048 x 2048 and 2720 x 1536. Other accepted files are untested.",
        ),
        template_lora_visible=True,
        template_lora_override_allowed=True,
        default_template_lora_enabled=False,
        negative_prompt_mode="zeroed",
        encoder_family="minimax_h3_image",
        runtime_adapter_id="minimax_h3_image",
        official_template_path="comfyui-workflow-templates==0.11.145:image_minimax_h3_image_t2i.json",
        diffusion_model_hints=("minimax_h3_image",),
        diffusion_model_priority_hints=tuple((name,) for name in MINIMAX_H3_IMAGE_FILES["diffusion_models"]),
        official_text_encoder_names=MINIMAX_H3_IMAGE_FILES["text_encoders"][:1],
        official_vae_names=MINIMAX_H3_IMAGE_FILES["vae"],
        text_encoder_hints=("qwen3vl_32b_minimax_h3",),
        text_encoder_priority_hints=tuple((name,) for name in MINIMAX_H3_IMAGE_FILES["text_encoders"]),
        vae_hints=("minimax_h3_image_vae",),
        vae_priority_hints=tuple((name,) for name in MINIMAX_H3_IMAGE_FILES["vae"]),
        max_dimension=6272,
        dimension_step=32,
        max_area_megapixels=20.0,
    ),
    _template_entry(
        id="qwen_image_edit",
        title="Qwen-Image Edit",
        public_base_family="qwen_image_edit",
        default_width=1328,
        default_height=1328,
        default_steps=4,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Legacy Qwen-Image Edit compatibility preset retained on the dedicated edit-flow seam.",
        aliases=("qwen image edit", "qwen-image edit"),
        notes=(
            "Retains the pre-2511 Qwen-Image Edit compatibility defaults.",
            "Edit flow requires a source image but does not require a mask.",
            "Current Qwen 2509 plus-encoder parity is not silently substituted for this saved-request lane.",
            "Template LoRA stays explicit and defaults to the official lightning LoRA, but may be overridden with truthful drift messaging.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="single",
        max_direct_references=1,
        encoder_family="qwen_image_edit",
        template_lora_chain_mode="single",
        shift_visible=True,
        default_shift=3.0,
        edit_megapixels_visible=True,
        default_edit_megapixels=1.5,
        template_lora_visible=True,
        template_lora_override_allowed=True,
        official_template_lora_label="Qwen-Image-Edit-Lightning-4steps-V1.0-bf16.safetensors",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="qwen_image_edit",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_qwen_image_edit.json",
        diffusion_model_hints=("qwen_image_edit", "qwen-image-edit"),
        diffusion_model_priority_hints=(
            ("qwen", "image", "edit", "fp8", "e4m3fn"),
            ("qwen_image_edit", "fp8", "e4m3fn"),
            ("qwen", "image", "edit", "fp8"),
            ("qwen", "image", "edit"),
        ),
        diffusion_model_deny_hints=(
            "lightning",
            "lora",
            "turbo",
            "2512",
            "firered",
            "fire-red",
            "2509",
            "2511",
            "transformer",
        ),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("qwen_2.5_vl",), ("qwen2.5-vl",), ("qwen", "image")),
        template_lora_priority_hints=(
            ("qwen", "image", "edit", "lightning", "4steps"),
            ("qwen", "image", "edit", "lora", "4steps"),
            ("qwen", "edit", "lightning", "4steps"),
        ),
        vae_hints=("qwen", "qwen-image", "qwen_image"),
        vae_priority_hints=(("qwen", "vae"), ("qwen", "image"), ("qwen",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="qwen_image_edit_multi_lora",
        title="Qwen-Image Edit Multi-LoRA",
        public_base_family="qwen_image_edit",
        default_width=1328,
        default_height=1328,
        default_steps=4,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Legacy Qwen-Image Edit multi-LoRA compatibility preset retained on the dedicated edit-flow seam.",
        aliases=(
            "qwen image edit multi lora",
            "qwen-image edit multi lora",
            "qwen image edit triple lora",
        ),
        notes=(
            "Retains the pre-2511 Qwen-Image Edit multi-LoRA compatibility defaults.",
            "Edit flow requires a source image but does not require a mask.",
            "Template-owned lightning LoRA is stacked three times before any inline LoRA overrides.",
            "Current Qwen 2509 plus-encoder parity is not silently substituted for this saved-request lane.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="single",
        max_direct_references=1,
        encoder_family="qwen_image_edit",
        template_lora_chain_mode="triple",
        shift_visible=True,
        default_shift=3.0,
        edit_megapixels_visible=True,
        default_edit_megapixels=1.5,
        template_lora_visible=True,
        template_lora_override_allowed=True,
        official_template_lora_label="Qwen-Image-Edit-Lightning-4steps-V1.0-bf16.safetensors",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="qwen_image_edit",
        official_template_path="reference/workflow_templates/imageEdit/Qwen-image edit-multi-lora.json",
        diffusion_model_hints=("qwen", "image", "edit"),
        diffusion_model_priority_hints=(
            ("qwen", "image", "edit", "fp8", "e4m3fn"),
            ("qwen_image_edit", "fp8", "e4m3fn"),
            ("qwen", "image", "edit", "fp8"),
            ("qwen", "image", "edit"),
        ),
        diffusion_model_deny_hints=(
            "lightning",
            "lora",
            "turbo",
            "2512",
            "firered",
            "fire-red",
            "2509",
            "2511",
            "transformer",
        ),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("qwen_2.5_vl",), ("qwen2.5-vl",), ("qwen", "image")),
        template_lora_priority_hints=(
            ("qwen", "image", "edit", "lightning", "4steps"),
            ("qwen", "image", "edit", "lora", "4steps"),
            ("qwen", "edit", "lightning", "4steps"),
        ),
        vae_hints=("qwen", "qwen-image", "qwen_image"),
        vae_priority_hints=(("qwen", "vae"), ("qwen", "image"), ("qwen",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="qwen_image_edit_2511",
        title="Qwen-Image Edit 2511",
        public_base_family="qwen_image_edit",
        default_width=1328,
        default_height=1328,
        default_steps=40,
        default_cfg_scale=4.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Qwen-Image Edit 2511 template preset on the dedicated edit-flow seam.",
        aliases=("qwen image edit 2511", "qwen-image edit 2511", "qwen 2511 edit"),
        notes=(
            "Matches the official Qwen Image Edit 2511 template defaults.",
            "Edit flow requires one source image and accepts up to two optional direct references.",
            "Qwen 2511 uses the plus encoder and Flux reference-method nodes without a template-owned LoRA.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="multi",
        max_direct_references=3,
        encoder_family="qwen_image_edit_2511",
        template_lora_chain_mode="none",
        shift_visible=True,
        default_shift=3.1,
        edit_megapixels_visible=False,
        default_edit_megapixels=None,
        template_lora_visible=False,
        template_lora_override_allowed=False,
        official_template_lora_label="",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="qwen_image_edit",
        official_template_path="reference/ComfyUI/blueprints/Image Edit (Qwen 2511).json",
        diffusion_model_hints=("qwen", "image", "edit", "2511"),
        diffusion_model_priority_hints=(
            ("qwen_image_edit_2511", "bf16"),
            ("qwen", "image", "edit", "2511"),
            ("qwen", "2511", "edit"),
        ),
        diffusion_model_deny_hints=("lightning", "lora", "turbo", "2509", "2512", "firered", "fire-red", "fp8"),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("qwen_2.5_vl",), ("qwen2.5-vl",), ("qwen", "image")),
        vae_hints=("qwen", "qwen-image", "qwen_image"),
        vae_priority_hints=(("qwen", "vae"), ("qwen", "image"), ("qwen",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="firered_image_edit",
        title="FireRed Image Edit",
        public_base_family="firered_image_edit",
        default_width=1328,
        default_height=1328,
        default_steps=40,
        default_cfg_scale=4.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI FireRed Image Edit 1.1 base template preset on the dedicated edit-flow seam.",
        aliases=("firered image edit", "fire red image edit", "firered", "fire red"),
        notes=(
            "Matches the official FireRed Image Edit base template branch defaults.",
            "Edit flow requires one to three ordered source images and does not require a mask.",
            "This base lane keeps the official non-lightning branch and does not require a template-owned LoRA.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="multi",
        max_direct_references=3,
        encoder_family="qwen_image_edit_plus",
        template_lora_chain_mode="none",
        shift_visible=True,
        default_shift=3.1,
        edit_megapixels_visible=True,
        default_edit_megapixels=1.0,
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="qwen_image_edit",
        official_template_path="reference/ComfyUI/blueprints/Image Edit (FireRed Image Edit 1.1).json",
        diffusion_model_hints=("firered", "image", "edit"),
        diffusion_model_priority_hints=(
            ("firered", "image", "edit", "1.1", "transformer"),
            ("fire", "red", "image", "edit", "1.1", "transformer"),
        ),
        diffusion_model_deny_hints=("lightning", "lora", "qwen_image_edit", "2509", "2511", "1.0"),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("qwen_2.5_vl",), ("qwen2.5-vl",), ("qwen", "image")),
        vae_hints=("qwen", "qwen-image", "qwen_image"),
        vae_priority_hints=(("qwen", "vae"), ("qwen", "image"), ("qwen",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="firered_image_edit_lightning",
        title="FireRed Image Edit Lightning",
        public_base_family="firered_image_edit",
        default_width=1328,
        default_height=1328,
        default_steps=8,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI FireRed Image Edit 1.1 lightning template branch preset on the dedicated edit-flow seam.",
        aliases=(
            "firered image edit lightning",
            "fire red image edit lightning",
            "firered lightning",
            "fire red lightning",
        ),
        notes=(
            "Matches the official FireRed Image Edit lightning branch defaults.",
            "Edit flow requires one to three ordered source images and does not require a mask.",
            "Template LoRA stays explicit and defaults to the official FireRed lightning branch LoRA, but may be overridden with truthful drift messaging.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="multi",
        max_direct_references=3,
        encoder_family="qwen_image_edit_plus",
        template_lora_chain_mode="single",
        shift_visible=True,
        default_shift=3.1,
        edit_megapixels_visible=True,
        default_edit_megapixels=1.0,
        template_lora_visible=True,
        template_lora_override_allowed=True,
        official_template_lora_label="FireRed-Image-Edit-1.0-Lightning-8steps-v1.0.safetensors",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="qwen_image_edit",
        official_template_path="reference/ComfyUI/blueprints/Image Edit (FireRed Image Edit 1.1).json",
        diffusion_model_hints=("firered", "image", "edit"),
        diffusion_model_priority_hints=(
            ("firered", "image", "edit", "1.1", "transformer"),
            ("fire", "red", "image", "edit", "1.1", "transformer"),
        ),
        diffusion_model_deny_hints=("lightning", "lora", "qwen_image_edit", "2509", "2511", "1.0"),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("qwen_image_vae.safetensors",),
        text_encoder_hints=("qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("qwen_2.5_vl",), ("qwen2.5-vl",), ("qwen", "image")),
        template_lora_priority_hints=(
            ("firered", "image", "edit", "lightning", "8steps"),
            ("fire", "red", "image", "edit", "lightning", "8steps"),
        ),
        vae_hints=("qwen", "qwen-image", "qwen_image"),
        vae_priority_hints=(("qwen", "vae"), ("qwen", "image"), ("qwen",)),
        vae_deny_hints=("qwen_image_21", "qwen_image_2.1"),
    ),
    _template_entry(
        id="flux_kontext_dev_edit",
        title="Flux.1 Kontext Dev Edit",
        public_base_family="flux_kontext_dev_edit",
        default_width=1024,
        default_height=1024,
        default_steps=20,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Flux.1 Kontext Dev image-edit template preset on the current non-SD translation seam.",
        aliases=("flux.1 kontext dev edit", "flux kontext edit", "kontext edit"),
        notes=(
            "Matches the official Flux.1 Kontext Dev image-edit template defaults.",
            "Edit flow supports ordered multi-reference stitching and does not require a mask.",
            "The main reference image is used as the first stitched anchor in RookieUI's bounded first-wave adapter.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="multi",
        max_direct_references=3,
        encoder_family="flux_clip_text",
        template_lora_chain_mode="none",
        flux_guidance_visible=True,
        default_flux_guidance=2.5,
        negative_prompt_mode="zeroed",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="flux_kontext_dev_edit",
        official_template_path="comfyui-workflow-templates-json==0.1.66:flux_kontext_dev_basic.json",
        diffusion_model_hints=("kontext", "flux1"),
        diffusion_model_priority_hints=(
            ("flux1", "kontext", "dev"),
            ("flux", "kontext", "dev"),
            ("kontext",),
        ),
        official_text_encoder_names=("clip_l.safetensors", "t5xxl_fp8_e4m3fn_scaled.safetensors"),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("clip_l", "t5xxl", "kontext"),
        text_encoder_priority_hints=(("clip_l",), ("clip-l",), ("t5xxl", "fp8"), ("t5xxl",)),
        text_encoder_sequence_priority_hints=(
            (("clip_l",), ("t5xxl", "fp8", "scaled")),
            (("clip_l",), ("t5xxl", "fp8")),
            (("clip_l",), ("t5xxl",)),
        ),
        vae_hints=("kontext", "flux"),
        vae_priority_hints=(("ae",), ("kontext",), ("flux", "vae"), ("flux",)),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="flux2_image_edit",
        title="Flux.2 Image Edit",
        public_base_family="flux2_image_edit",
        default_width=1248,
        default_height=832,
        default_steps=20,
        default_cfg_scale=4.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Flux.2 image-edit template preset on the current non-SD translation seam.",
        aliases=("flux.2 image edit", "flux2 image edit"),
        notes=(
            "Matches the current Flux.2 image-edit template dimensions and core assets.",
            "Edit flow requires one ordered source image and does not require a mask.",
            "The optional turbo-LoRA branch remains out of scope until a dedicated profile is planned.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="single",
        max_direct_references=1,
        encoder_family="flux_clip_text",
        template_lora_chain_mode="none",
        flux_guidance_visible=True,
        default_flux_guidance=4.0,
        edit_megapixels_visible=True,
        default_edit_megapixels=1.0,
        scheduler_control_mode="flux2",
        negative_prompt_mode="unused",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="flux2_image_edit",
        official_template_path="reference/ComfyUI/blueprints/Image Edit (Flux.2 Dev).json",
        diffusion_model_hints=("flux2", "edit"),
        diffusion_model_priority_hints=(("flux2", "dev"), ("flux", "2", "image", "edit"), ("flux2",)),
        diffusion_model_deny_hints=("klein", "kontext"),
        official_text_encoder_names=("mistral_3_small_flux2_bf16.safetensors",),
        official_vae_names=("full_encoder_small_decoder.safetensors", "flux2-vae.safetensors"),
        text_encoder_hints=("mistral", "flux2"),
        text_encoder_priority_hints=(("mistral", "3", "small", "flux2"), ("mistral", "flux2"), ("mistral",)),
        vae_hints=("full_encoder_small_decoder", "flux2"),
        vae_priority_hints=(("full", "encoder", "small", "decoder"), ("flux2", "vae"), ("encoder", "decoder")),
    ),
    _template_entry(
        id="klein_9b_kv_image_edit",
        title="Flux.2 Klein 9B KV Image Edit",
        public_base_family="klein_9b_kv_image_edit",
        default_width=1024,
        default_height=1024,
        default_steps=4,
        default_cfg_scale=1.0,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Legacy Flux.2 Klein 9B KV image-edit compatibility preset retained on the current non-SD translation seam.",
        aliases=("flux.2 klein 9b kv image edit", "klein 9b kv image edit", "klein kv edit"),
        notes=(
            "Retains the older Flux.2 Klein 9B KV image-edit template defaults.",
            "Edit flow supports ordered multi-reference images and does not require a mask.",
            "The first-wave adapter keeps a bounded three-reference cap even though the shared latent chain can extend further.",
            "The current blueprint set exposes a separate Flux.2 Klein 4B image-edit blueprint that remains deferred from this drift sweep.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="multi",
        max_direct_references=3,
        encoder_family="flux_clip_text",
        template_lora_chain_mode="none",
        edit_megapixels_visible=True,
        default_edit_megapixels=1.0,
        scheduler_control_mode="flux2",
        negative_prompt_mode="zeroed",
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="klein_9b_kv_image_edit",
        official_template_path="comfyui-workflow-templates-json==0.1.66:image_flux2_klein_9b_kv_image_edit.json",
        diffusion_model_hints=("klein", "9b", "kv"),
        diffusion_model_priority_hints=(("flux", "2", "klein", "9b", "kv"), ("klein", "9b", "kv"), ("klein", "kv")),
        diffusion_model_deny_hints=("4b", "distill", "distilled", "base"),
        official_text_encoder_names=("qwen_3_8b_fp8mixed.safetensors",),
        official_vae_names=("flux2-vae.safetensors",),
        text_encoder_hints=("klein",),
        text_encoder_priority_hints=(("qwen_3_8b",), ("qwen3_8b",), ("klein", "9b"), ("klein",)),
        vae_hints=("flux2", "klein"),
        vae_priority_hints=(("flux2", "vae"), ("klein", "9b"), ("encoder", "decoder")),
    ),
    _template_entry(
        id="longcat_image_edit",
        title="Longcat Image Edit",
        public_base_family="longcat_image_edit",
        default_width=1024,
        default_height=1024,
        default_steps=50,
        default_cfg_scale=4.5,
        default_sampler="euler",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Longcat image-edit template preset on the current non-SD translation seam.",
        aliases=("longcat image edit", "longcat edit"),
        notes=(
            "Matches the official Longcat image-edit template defaults.",
            "Edit flow requires one ordered source image and does not require a mask.",
            "Longcat edit keeps the Qwen-style edit encoder but applies Flux-family reference-method metadata before sampling.",
        ),
        image_edit_profile=True,
        request_contract_surface="img2img",
        reference_input_mode="single",
        max_direct_references=1,
        encoder_family="qwen_image_edit",
        template_lora_chain_mode="none",
        flux_guidance_visible=True,
        default_flux_guidance=4.5,
        edit_megapixels_visible=True,
        default_edit_megapixels=1.0,
        flow_kind="edit",
        available_surface_flows=("img2img",),
        runtime_adapter_id="longcat_image_edit",
        official_template_path="reference/ComfyUI/blueprints/Image Edit (LongCat Image Edit).json",
        diffusion_model_hints=("longcat", "edit"),
        diffusion_model_priority_hints=(("longcat", "image", "edit"), ("longcat", "edit"), ("longcat",)),
        official_text_encoder_names=("qwen_2.5_vl_7b_fp8_scaled.safetensors",),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_hints=("longcat", "qwen_2.5_vl", "qwen2.5-vl"),
        text_encoder_priority_hints=(("qwen_2.5_vl_7b",), ("longcat",), ("qwen_2.5_vl",), ("qwen2.5-vl",)),
        vae_hints=("longcat",),
        vae_priority_hints=(("ae",), ("longcat",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2", "video", "avatar"),
    ),
    _template_entry(
        id="z_image",
        supported_adjuncts=("hires", "adetailer"),
        title="Z-Image",
        public_base_family="z_image",
        default_width=1024,
        default_height=1024,
        default_steps=25,
        default_cfg_scale=4.0,
        default_sampler="res_multistep",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Z-Image template preset on the current non-SD translation seam.",
        aliases=("lumina", "z-image", "z image", "lumina2"),
        notes=(
            "Matches the official Z-Image template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_4b pairing.",
        ),
        shift_visible=True,
        default_shift=3.0,
        runtime_adapter_id="z_image",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Z-Image-Base).json",
        diffusion_model_hints=("z-image", "z_image", "zimage"),
        diffusion_model_priority_hints=(("z_image",), ("z-image",), ("z", "image")),
        official_text_encoder_names=("qwen_3_4b.safetensors",),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_priority_hints=(("qwen_3_4b",), ("qwen3_4b",), ("z_image",), ("z-image",), ("lumina",)),
        vae_hints=("z-image", "z_image"),
        vae_priority_hints=(("ae",), ("z-image",), ("z_image",), ("lumina",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2"),
    ),
    _template_entry(
        id="z_image_turbo",
        supported_adjuncts=("hires", "controlnet", "adetailer"),
        controlnet_unit_limit=1,
        adetailer_checkpoint_category="diffusion_models",
        title="Z-Image Turbo",
        public_base_family="z_image",
        default_width=1024,
        default_height=1024,
        default_steps=8,
        default_cfg_scale=1.0,
        default_sampler="res_multistep",
        default_scheduler="simple",
        compatibility_summary="Official ComfyUI Z-Image Turbo template preset on the current non-SD translation seam.",
        aliases=("zit", "z-image-turbo", "z image turbo"),
        notes=(
            "Matches the official Z-Image Turbo template defaults.",
            "Text Encoder selector stays hidden because the official template owns the fixed qwen_3_4b pairing.",
        ),
        shift_visible=True,
        default_shift=3.0,
        negative_prompt_mode="zeroed",
        runtime_adapter_id="z_image",
        official_template_path="reference/ComfyUI/blueprints/Text to Image (Z-Image-Turbo).json",
        diffusion_model_hints=("z-image", "z_image", "zimage", "turbo"),
        diffusion_model_priority_hints=(("z_image", "turbo"), ("z-image", "turbo"), ("z", "image", "turbo")),
        official_text_encoder_names=("qwen_3_4b.safetensors",),
        official_vae_names=("ae.safetensors", "ae.sft"),
        text_encoder_priority_hints=(("qwen_3_4b",), ("qwen3_4b",), ("z_image", "turbo"), ("z-image", "turbo"), ("lumina",)),
        vae_hints=("z-image", "z_image"),
        vae_priority_hints=(("ae",), ("z-image", "turbo"), ("z_image", "turbo"), ("z-image",), ("z_image",), ("lumina",), ("flux", "vae")),
        vae_deny_hints=("qwen", "flux2"),
    ),
)

CURRENT_HOST_DEFERRED_PROFILE_IDS = frozenset(
    {
        "klein_4b_distilled",
        "klein_9b_distilled",
        "qwen_image_edit_multi_lora",
    }
)
# Backward-compatible private alias for internal callers that predate the
# explicit projection contract export.
_CURRENT_HOST_DEFERRED_PROFILE_IDS = CURRENT_HOST_DEFERRED_PROFILE_IDS
# IMPORTANT: profiles without an accepted current source graph must fail closed
# before registry, preset, selector, or runtime-adapter exposure.
_MANIFEST_ENTRIES: tuple[FamilyTemplateManifestEntry, ...] = tuple(
    entry for entry in _ALL_MANIFEST_ENTRIES if entry.id not in _CURRENT_HOST_DEFERRED_PROFILE_IDS
)


def list_family_template_manifest_entries() -> list[FamilyTemplateManifestEntry]:
    return list(_MANIFEST_ENTRIES)


def _normalized_aliases(entry: FamilyTemplateManifestEntry) -> tuple[str, ...]:
    return tuple(str(alias or "").strip().lower() for alias in entry.aliases if str(alias or "").strip())


def get_family_template_manifest_entry(family_id: str) -> FamilyTemplateManifestEntry:
    normalized = (family_id or "").strip().lower()
    if not normalized:
        normalized = "sd15"
    for entry in _MANIFEST_ENTRIES:
        if entry.id == normalized:
            return entry
        if normalized in _normalized_aliases(entry):
            return entry
    raise ValueError(f"Unsupported RookieUI model family: {family_id}")


def build_model_family_registry_payload() -> dict[str, object]:
    return {
        "contract_version": MODEL_FAMILY_REGISTRY_CONTRACT_VERSION,
        "entries": [entry.to_registry_payload() for entry in _MANIFEST_ENTRIES],
    }


def _normalized_surface_flow(surface_flow: str) -> str:
    return str(surface_flow or "").strip().lower()


def list_manifest_entries_for_surface_flow(surface_flow: str) -> list[FamilyTemplateManifestEntry]:
    normalized_surface_flow = _normalized_surface_flow(surface_flow)
    if not normalized_surface_flow:
        return list(_MANIFEST_ENTRIES)
    return [
        entry
        for entry in _MANIFEST_ENTRIES
        if normalized_surface_flow in {flow.strip().lower() for flow in entry.available_surface_flows}
    ]


def supports_surface_flow(family_id: str, surface_flow: str) -> bool:
    entry = get_family_template_manifest_entry(family_id)
    normalized_surface_flow = _normalized_surface_flow(surface_flow)
    if not normalized_surface_flow:
        return True
    return normalized_surface_flow in {flow.strip().lower() for flow in entry.available_surface_flows}


def build_primary_model_category_by_family() -> dict[str, str]:
    category_map: dict[str, str] = {}
    for entry in _MANIFEST_ENTRIES:
        category_map[entry.id] = entry.primary_model_category
        public_base_family = str(entry.public_base_family or "").strip().lower()
        if public_base_family and public_base_family not in category_map:
            category_map[public_base_family] = entry.primary_model_category
        for alias in _normalized_aliases(entry):
            category_map[alias] = entry.primary_model_category
    return category_map


def list_non_sd_manifest_entries() -> list[FamilyTemplateManifestEntry]:
    return [entry for entry in _MANIFEST_ENTRIES if entry.support_tier != "parity"]


def list_non_sd_txt2img_manifest_entries() -> list[FamilyTemplateManifestEntry]:
    return [
        entry
        for entry in list_non_sd_manifest_entries()
        if entry.flow_kind == "txt2img"
    ]


def list_non_sd_edit_manifest_entries() -> list[FamilyTemplateManifestEntry]:
    return [
        entry
        for entry in list_non_sd_manifest_entries()
        if entry.flow_kind == "edit"
    ]


def build_non_sd_txt2img_profile_ids() -> tuple[str, ...]:
    return tuple(entry.id for entry in list_non_sd_txt2img_manifest_entries())


def build_non_sd_edit_profile_ids() -> tuple[str, ...]:
    return tuple(entry.id for entry in list_non_sd_edit_manifest_entries())


def build_non_sd_catalog_profile_ids() -> tuple[str, ...]:
    return build_non_sd_txt2img_profile_ids() + build_non_sd_edit_profile_ids()


def build_non_sd_runtime_adapter_map() -> dict[str, str]:
    return {
        entry.id: entry.runtime_adapter_id
        for entry in list_non_sd_manifest_entries()
        if entry.runtime_adapter_id
    }


def build_non_sd_shift_expectations() -> dict[str, float]:
    return {
        entry.id: float(entry.default_shift)
        for entry in list_non_sd_txt2img_manifest_entries()
        if entry.shift_visible and entry.default_shift is not None
    }


def build_non_sd_flux_guidance_expectations() -> dict[str, float]:
    return {
        entry.id: float(entry.default_flux_guidance)
        for entry in list_non_sd_txt2img_manifest_entries()
        if entry.flux_guidance_visible and entry.default_flux_guidance is not None
    }


def build_non_sd_prompt_enhancement_expectations() -> dict[str, bool]:
    return {
        entry.id: bool(entry.default_prompt_enhancement_enabled)
        for entry in list_non_sd_txt2img_manifest_entries()
        if entry.prompt_enhancement_visible
    }


def build_non_sd_edit_megapixels_expectations() -> dict[str, float]:
    return {
        entry.id: float(entry.default_edit_megapixels)
        for entry in list_non_sd_edit_manifest_entries()
        if entry.edit_megapixels_visible and entry.default_edit_megapixels is not None
    }


def build_diffusion_model_priority_hints_by_profile() -> dict[str, tuple[tuple[str, ...], ...]]:
    return {
        entry.id: entry.diffusion_model_priority_hints
        for entry in list_non_sd_manifest_entries()
        if entry.diffusion_model_priority_hints
    }


def build_diffusion_model_hints_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.diffusion_model_hints
        for entry in list_non_sd_manifest_entries()
        if entry.diffusion_model_hints
    }


def build_diffusion_model_deny_hints_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.diffusion_model_deny_hints
        for entry in list_non_sd_manifest_entries()
        if entry.diffusion_model_deny_hints
    }


def build_text_encoder_priority_hints_by_profile() -> dict[str, tuple[tuple[str, ...], ...]]:
    return {
        entry.id: entry.text_encoder_priority_hints
        for entry in list_non_sd_manifest_entries()
        if entry.text_encoder_priority_hints
    }


def build_text_encoder_hints_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.text_encoder_hints
        for entry in list_non_sd_manifest_entries()
        if entry.text_encoder_hints
    }


def build_text_encoder_sequence_hints_by_profile() -> dict[str, tuple[tuple[tuple[str, ...], ...], ...]]:
    return {
        entry.id: entry.text_encoder_sequence_priority_hints
        for entry in list_non_sd_manifest_entries()
        if entry.text_encoder_sequence_priority_hints
    }


def build_aux_text_encoder_priority_hints_by_profile() -> dict[str, tuple[tuple[str, ...], ...]]:
    return {
        entry.id: entry.aux_text_encoder_priority_hints
        for entry in list_non_sd_manifest_entries()
        if entry.aux_text_encoder_priority_hints
    }


def build_template_lora_priority_hints_by_profile() -> dict[str, tuple[tuple[str, ...], ...]]:
    return {
        entry.id: entry.template_lora_priority_hints
        for entry in list_non_sd_manifest_entries()
        if entry.template_lora_priority_hints
    }


def build_vae_priority_hints_by_profile() -> dict[str, tuple[tuple[str, ...], ...]]:
    return {
        entry.id: entry.vae_priority_hints
        for entry in list_non_sd_manifest_entries()
        if entry.vae_priority_hints
    }


def build_official_text_encoder_names_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.official_text_encoder_names
        for entry in list_non_sd_manifest_entries()
        if entry.official_text_encoder_names
    }


def build_official_vae_names_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.official_vae_names
        for entry in list_non_sd_manifest_entries()
        if entry.official_vae_names
    }


def build_vae_hints_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.vae_hints
        for entry in list_non_sd_manifest_entries()
        if entry.vae_hints
    }


def build_vae_deny_hints_by_profile() -> dict[str, tuple[str, ...]]:
    return {
        entry.id: entry.vae_deny_hints
        for entry in list_non_sd_manifest_entries()
        if entry.vae_deny_hints
    }
