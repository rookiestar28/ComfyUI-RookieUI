from __future__ import annotations

from rookieui.contracts.generation import (
    NormalizedImg2ImgRequest,
    NormalizedTxt2ImgRequest,
)
from rookieui.contracts.model_family_registry import get_model_family_registry_entry
from rookieui.contracts.prompt_dsl import PromptLoraActivation
from rookieui.services.workflow_builders import prompt_conditioning
from rookieui.services.workflow_builders.adetailer import _append_decode_adetailer_and_save
from rookieui.services.workflow_builders.controlnet import _build_controlnet_pass_references
from rookieui.services.workflow_builders.core import (
    NodeIdAllocator,
    _append_img2img_resize_node,
    _append_latent_resize_node,
    _build_sampler_node,
    _resolve_model_sources,
)
from rookieui.services.workflow_builders.non_sd_templates import _append_model_sampling_node, _float_or_default


def _build_sd15_txt2img_graph(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    model_source, clip_source, vae_source, lora_chain = _resolve_model_sources(
        workflow,
        request,
        allocator=allocator,
    )
    positive_id, negative_id = prompt_conditioning._build_sd15_conditioning(
        workflow,
        request,
        allocator=allocator,
        clip_source=clip_source,
    )
    (positive_ref, negative_ref), (hires_positive_ref, hires_negative_ref) = _build_controlnet_pass_references(
        workflow,
        allocator=allocator,
        request=request,
        positive_ref=positive_id,
        negative_ref=negative_id,
        model_source=model_source,
        vae_source=vae_source,
    )
    latent_id = allocator.next()
    sampler_id = allocator.next()

    workflow[latent_id] = {
        "class_type": "EmptyLatentImage",
        "inputs": {
            "width": request.width,
            "height": request.height,
            "batch_size": request.batch_size,
        },
    }
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_ref,
        negative_id=negative_ref,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    final_sampler_id = sampler_id
    decode_id = allocator.next()
    save_id = allocator.next()
    if request.hires_enabled:
        upscale_id = decode_id
        hires_sampler_id = save_id
        decode_id = allocator.next()
        save_id = allocator.next()
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        _build_sampler_node(
            workflow,
            node_id=hires_sampler_id,
            positive_id=hires_positive_ref,
            negative_id=hires_negative_ref,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=model_source,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
        final_sampler_id = hires_sampler_id
    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=final_sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=model_source,
        clip_source=clip_source,
        vae_source=vae_source,
        width=request.width,
        height=request.height,
        lora_sources=lora_chain,
    )
    return workflow


_SHIFT_NODE_BY_ADAPTER = {"hidream": "ModelSamplingSD3", "z_image": "ModelSamplingAuraFlow"}


def _append_profile_sampling_shift(
    workflow: dict[str, object],
    request: NormalizedTxt2ImgRequest,
    *,
    allocator: NodeIdAllocator,
    model_source: list[object],
) -> list[object]:
    # CRITICAL: the Hires and ADetailer passes sample with this model too, so the profile's shift node
    # must sit before the first sampler.
    if request.primary_model_category != "diffusion_models":
        return model_source
    class_type = _SHIFT_NODE_BY_ADAPTER.get(get_model_family_registry_entry(request.profile).runtime_adapter_id)
    if class_type is None:
        return model_source
    return _append_model_sampling_node(
        workflow,
        allocator=allocator,
        class_type=class_type,
        model_source=model_source,
        shift=_float_or_default(request.shift),
    )


def _build_sdxl_txt2img_graph(request: NormalizedTxt2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    model_source, clip_source, vae_source, lora_chain = _resolve_model_sources(
        workflow,
        request,
        allocator=allocator,
    )
    model_source = _append_profile_sampling_shift(workflow, request, allocator=allocator, model_source=model_source)

    def unit_sources(
        activations: list[PromptLoraActivation], own_model: list[object] | None = None
    ) -> tuple[list[object], list[object]]:
        # The page's order: LoRAs, then the profile's shift. A unit's own diffusion model takes the same way.
        model, clip = lora_chain(activations, own_model)
        return _append_profile_sampling_shift(workflow, request, allocator=allocator, model_source=model), clip

    positive_id, negative_id = prompt_conditioning._build_sdxl_conditioning(
        workflow,
        request,
        allocator=allocator,
        width=request.width,
        height=request.height,
        clip_source=clip_source,
    )
    (positive_ref, negative_ref), (hires_positive_ref, hires_negative_ref) = _build_controlnet_pass_references(
        workflow,
        allocator=allocator,
        request=request,
        positive_ref=positive_id,
        negative_ref=negative_id,
        model_source=model_source,
        vae_source=vae_source,
    )
    latent_id = allocator.next()
    workflow[latent_id] = {
        "class_type": "EmptyLatentImage",
        "inputs": {
            "width": request.width,
            "height": request.height,
            "batch_size": request.batch_size,
        },
    }
    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_ref,
        negative_id=negative_ref,
        latent_id=latent_id,
        request=request,
        denoise=1.0,
        model_source=model_source,
    )
    final_sampler_id = sampler_id
    decode_id = allocator.next()
    save_id = allocator.next()
    if request.hires_enabled:
        upscale_id = decode_id
        hires_sampler_id = save_id
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        _build_sampler_node(
            workflow,
            node_id=hires_sampler_id,
            positive_id=hires_positive_ref,
            negative_id=hires_negative_ref,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=model_source,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
        final_sampler_id = hires_sampler_id
        decode_id = allocator.next()
        save_id = allocator.next()
    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=final_sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=model_source,
        clip_source=clip_source,
        vae_source=vae_source,
        width=request.width,
        height=request.height,
        lora_sources=unit_sources,
    )
    return workflow


def _build_sd15_img2img_graph(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    model_source, clip_source, vae_source, lora_chain = _resolve_model_sources(
        workflow,
        request,
        allocator=allocator,
    )
    positive_id, negative_id = prompt_conditioning._build_sd15_conditioning(
        workflow,
        request,
        allocator=allocator,
        clip_source=clip_source,
    )
    (positive_ref, negative_ref), (hires_positive_ref, hires_negative_ref) = _build_controlnet_pass_references(
        workflow,
        allocator=allocator,
        request=request,
        positive_ref=positive_id,
        negative_ref=negative_id,
        model_source=model_source,
        vae_source=vae_source,
    )
    image_id = allocator.next()
    workflow[image_id] = {
        "class_type": "RookieUILoadAssetImage",
        "inputs": {
            "asset_handle": request.image_asset,
        },
    }

    resized_image_id = _append_img2img_resize_node(
        workflow,
        source_image_id=image_id,
        request=request,
        allocator=allocator,
    )

    encode_id = allocator.next()
    workflow[encode_id] = {
        "class_type": "VAEEncode",
        "inputs": {
            "pixels": [resized_image_id, 0],
            "vae": vae_source,
        },
    }

    latent_id = _append_latent_resize_node(
        workflow,
        latent_id=encode_id,
        request=request,
        allocator=allocator,
    )

    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_ref,
        negative_id=negative_ref,
        latent_id=latent_id,
        request=request,
        denoise=request.denoise_strength,
        model_source=model_source,
    )
    final_sampler_id = sampler_id
    decode_id = allocator.next()
    save_id = allocator.next()
    if request.hires_enabled:
        upscale_id = decode_id
        hires_sampler_id = save_id
        decode_id = allocator.next()
        save_id = allocator.next()
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        _build_sampler_node(
            workflow,
            node_id=hires_sampler_id,
            positive_id=hires_positive_ref,
            negative_id=hires_negative_ref,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=model_source,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
        final_sampler_id = hires_sampler_id
    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=final_sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=model_source,
        clip_source=clip_source,
        vae_source=vae_source,
        width=request.width,
        height=request.height,
        lora_sources=lora_chain,
    )
    return workflow


def _build_sdxl_img2img_graph(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    model_source, clip_source, vae_source, lora_chain = _resolve_model_sources(
        workflow,
        request,
        allocator=allocator,
    )
    positive_id, negative_id = prompt_conditioning._build_sdxl_conditioning(
        workflow,
        request,
        allocator=allocator,
        width=request.width,
        height=request.height,
        clip_source=clip_source,
    )
    (positive_ref, negative_ref), (hires_positive_ref, hires_negative_ref) = _build_controlnet_pass_references(
        workflow,
        allocator=allocator,
        request=request,
        positive_ref=positive_id,
        negative_ref=negative_id,
        model_source=model_source,
        vae_source=vae_source,
    )
    image_id = allocator.next()
    workflow[image_id] = {
        "class_type": "RookieUILoadAssetImage",
        "inputs": {
            "asset_handle": request.image_asset,
        },
    }

    resized_image_id = _append_img2img_resize_node(
        workflow,
        source_image_id=image_id,
        request=request,
        allocator=allocator,
    )

    encode_id = allocator.next()
    workflow[encode_id] = {
        "class_type": "VAEEncode",
        "inputs": {
            "pixels": [resized_image_id, 0],
            "vae": vae_source,
        },
    }

    latent_id = _append_latent_resize_node(
        workflow,
        latent_id=encode_id,
        request=request,
        allocator=allocator,
    )

    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_ref,
        negative_id=negative_ref,
        latent_id=latent_id,
        request=request,
        denoise=request.denoise_strength,
        model_source=model_source,
    )
    final_sampler_id = sampler_id
    decode_id = allocator.next()
    save_id = allocator.next()
    if request.hires_enabled:
        upscale_id = decode_id
        hires_sampler_id = save_id
        decode_id = allocator.next()
        save_id = allocator.next()
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        _build_sampler_node(
            workflow,
            node_id=hires_sampler_id,
            positive_id=hires_positive_ref,
            negative_id=hires_negative_ref,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=model_source,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
        final_sampler_id = hires_sampler_id
    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=final_sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=model_source,
        clip_source=clip_source,
        vae_source=vae_source,
        width=request.width,
        height=request.height,
        lora_sources=lora_chain,
    )
    return workflow


def _build_sd15_inpaint_graph(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    model_source, clip_source, vae_source, lora_chain = _resolve_model_sources(
        workflow,
        request,
        allocator=allocator,
    )
    positive_id, negative_id = prompt_conditioning._build_sd15_conditioning(
        workflow,
        request,
        allocator=allocator,
        clip_source=clip_source,
    )
    (positive_ref, negative_ref), (hires_positive_ref, hires_negative_ref) = _build_controlnet_pass_references(
        workflow,
        allocator=allocator,
        request=request,
        positive_ref=positive_id,
        negative_ref=negative_id,
        model_source=model_source,
        vae_source=vae_source,
    )
    image_id = allocator.next()
    workflow[image_id] = {
        "class_type": "RookieUILoadAssetImage",
        "inputs": {
            "asset_handle": request.image_asset,
        },
    }

    resized_image_id = _append_img2img_resize_node(
        workflow,
        source_image_id=image_id,
        request=request,
        allocator=allocator,
    )

    mask_id = allocator.next()
    workflow[mask_id] = {
        "class_type": "RookieUILoadAssetMask",
        "inputs": {
            "asset_handle": request.mask_asset,
            "channel": "red",
            "invert": request.inpaint_mask_mode == "inpaint_not_masked",
            "blur_radius": request.mask_blur,
        },
    }

    grow_mask_by = request.grow_mask_by
    if request.inpaint_area == "only_masked":
        grow_mask_by = max(grow_mask_by, request.inpaint_padding)

    encode_id = allocator.next()
    workflow[encode_id] = {
        "class_type": "RookieUIVAEEncodeForInpaint",
        "inputs": {
            "pixels": [resized_image_id, 0],
            "vae": vae_source,
            "mask": [mask_id, 0],
            "grow_mask_by": grow_mask_by,
            "masked_content": request.inpaint_masked_content,
            "seed": request.execution_seed,
            "soft_inpainting_enabled": request.soft_inpainting_enabled,
            "soft_inpainting_schedule_bias": request.soft_inpainting_schedule_bias,
            "soft_inpainting_preservation_strength": request.soft_inpainting_preservation_strength,
            "soft_inpainting_transition_contrast_boost": request.soft_inpainting_transition_contrast_boost,
            "soft_inpainting_mask_influence": request.soft_inpainting_mask_influence,
            "soft_inpainting_difference_threshold": request.soft_inpainting_difference_threshold,
            "soft_inpainting_difference_contrast": request.soft_inpainting_difference_contrast,
        },
    }

    latent_id = _append_latent_resize_node(
        workflow,
        latent_id=encode_id,
        request=request,
        allocator=allocator,
    )

    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_ref,
        negative_id=negative_ref,
        latent_id=latent_id,
        request=request,
        denoise=request.denoise_strength,
        model_source=model_source,
    )
    final_sampler_id = sampler_id
    decode_id = allocator.next()
    save_id = allocator.next()
    if request.hires_enabled:
        upscale_id = decode_id
        hires_sampler_id = save_id
        decode_id = allocator.next()
        save_id = allocator.next()
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        _build_sampler_node(
            workflow,
            node_id=hires_sampler_id,
            positive_id=hires_positive_ref,
            negative_id=hires_negative_ref,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=model_source,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
        final_sampler_id = hires_sampler_id
    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=final_sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=model_source,
        clip_source=clip_source,
        vae_source=vae_source,
        width=request.width,
        height=request.height,
        lora_sources=lora_chain,
    )
    return workflow


def _build_sdxl_inpaint_graph(request: NormalizedImg2ImgRequest) -> dict[str, object]:
    allocator = NodeIdAllocator(start=1)
    workflow: dict[str, object] = {}
    model_source, clip_source, vae_source, lora_chain = _resolve_model_sources(
        workflow,
        request,
        allocator=allocator,
    )
    positive_id, negative_id = prompt_conditioning._build_sdxl_conditioning(
        workflow,
        request,
        allocator=allocator,
        width=request.width,
        height=request.height,
        clip_source=clip_source,
    )
    (positive_ref, negative_ref), (hires_positive_ref, hires_negative_ref) = _build_controlnet_pass_references(
        workflow,
        allocator=allocator,
        request=request,
        positive_ref=positive_id,
        negative_ref=negative_id,
        model_source=model_source,
        vae_source=vae_source,
    )
    image_id = allocator.next()
    workflow[image_id] = {
        "class_type": "RookieUILoadAssetImage",
        "inputs": {
            "asset_handle": request.image_asset,
        },
    }

    resized_image_id = _append_img2img_resize_node(
        workflow,
        source_image_id=image_id,
        request=request,
        allocator=allocator,
    )

    mask_id = allocator.next()
    workflow[mask_id] = {
        "class_type": "RookieUILoadAssetMask",
        "inputs": {
            "asset_handle": request.mask_asset,
            "channel": "red",
            "invert": request.inpaint_mask_mode == "inpaint_not_masked",
            "blur_radius": request.mask_blur,
        },
    }

    grow_mask_by = request.grow_mask_by
    if request.inpaint_area == "only_masked":
        grow_mask_by = max(grow_mask_by, request.inpaint_padding)

    encode_id = allocator.next()
    workflow[encode_id] = {
        "class_type": "RookieUIVAEEncodeForInpaint",
        "inputs": {
            "pixels": [resized_image_id, 0],
            "vae": vae_source,
            "mask": [mask_id, 0],
            "grow_mask_by": grow_mask_by,
            "masked_content": request.inpaint_masked_content,
            "seed": request.execution_seed,
            "soft_inpainting_enabled": request.soft_inpainting_enabled,
            "soft_inpainting_schedule_bias": request.soft_inpainting_schedule_bias,
            "soft_inpainting_preservation_strength": request.soft_inpainting_preservation_strength,
            "soft_inpainting_transition_contrast_boost": request.soft_inpainting_transition_contrast_boost,
            "soft_inpainting_mask_influence": request.soft_inpainting_mask_influence,
            "soft_inpainting_difference_threshold": request.soft_inpainting_difference_threshold,
            "soft_inpainting_difference_contrast": request.soft_inpainting_difference_contrast,
        },
    }

    latent_id = _append_latent_resize_node(
        workflow,
        latent_id=encode_id,
        request=request,
        allocator=allocator,
    )

    sampler_id = allocator.next()
    _build_sampler_node(
        workflow,
        node_id=sampler_id,
        positive_id=positive_ref,
        negative_id=negative_ref,
        latent_id=latent_id,
        request=request,
        denoise=request.denoise_strength,
        model_source=model_source,
    )
    final_sampler_id = sampler_id
    decode_id = allocator.next()
    save_id = allocator.next()
    if request.hires_enabled:
        upscale_id = decode_id
        hires_sampler_id = save_id
        decode_id = allocator.next()
        save_id = allocator.next()
        workflow[upscale_id] = {
            "class_type": "LatentUpscaleBy",
            "inputs": {
                "samples": [sampler_id, 0],
                "upscale_method": request.hires_upscale_method,
                "scale_by": request.hires_scale,
            },
        }
        _build_sampler_node(
            workflow,
            node_id=hires_sampler_id,
            positive_id=hires_positive_ref,
            negative_id=hires_negative_ref,
            latent_id=upscale_id,
            request=request,
            denoise=request.hires_denoise,
            model_source=model_source,
            seed=request.execution_seed,
            steps=request.hires_steps,
        )
        final_sampler_id = hires_sampler_id
    _append_decode_adetailer_and_save(
        workflow,
        allocator=allocator,
        sampler_id=final_sampler_id,
        decode_id=decode_id,
        save_id=save_id,
        request=request,
        model_source=model_source,
        clip_source=clip_source,
        vae_source=vae_source,
        width=request.width,
        height=request.height,
        lora_sources=lora_chain,
    )
    return workflow
