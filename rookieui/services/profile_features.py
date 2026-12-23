"""Which optional features (Hires, ControlNet, ADetailer) each model profile supports.

One owner for the support rules, so the request normalizers, the workflow translation and
XYZ Plot cannot disagree about what counts as a feature in use.
"""

from __future__ import annotations

from collections.abc import Iterable

from rookieui.contracts.adetailer import NormalizedADetailerRequest, NormalizedADetailerUnitRequest
from rookieui.contracts.generation import NormalizedImg2ImgRequest, NormalizedTxt2ImgRequest
from rookieui.contracts.model_family_registry import (
    ModelFamilyRegistryEntry,
    get_model_family_registry_entry,
)
from rookieui.security.request_guard import normalize_option_label
from rookieui.services.adetailer import normalize_adetailer_payload
from rookieui.services.coercion import coerce_bool
from rookieui.services.controlnet_normalization import (
    read_controlnet_unit_enabled,
    select_controlnet_unit_payloads,
)
from rookieui.services.controlnet_warnings import is_controlnet_alias_enabled, is_controlnet_enabled
from rookieui.services.parity_matrix import get_parity_profile
from rookieui.services.workflow_builders.adetailer import _is_adetailer_unit_active

HIRES = "hires"
CONTROLNET = "controlnet"
ADETAILER = "adetailer"

_FEATURE_LABELS = ((HIRES, "Hires"), (CONTROLNET, "ControlNet"), (ADETAILER, "ADetailer"))
_SAME_CHECKPOINT = "Use same checkpoint"
# Keep equal to the axes for which the XYZ Plot session runner switches Hires on.
_HIRES_AXIS_IDS = frozenset({"hires_steps", "hires_upscaler"})
# This profile applies ControlNet as a patch on the model: a detail pass can only repeat a Canny map of its own
# picture, and it takes no ControlNet model of its own.
_PATCH_CONTROLNET_PROFILE = "z_image_turbo"


def _adetailer_units_that_run(
    adetailer: NormalizedADetailerRequest | None,
    *,
    surface: str,
) -> list[NormalizedADetailerUnitRequest]:
    # IMPORTANT: mirror the early returns of the ADetailer builder. A unit that adds no node is not
    # a feature in use, so it must neither be refused nor change which workflow is built.
    if adetailer is None or not adetailer.enabled:
        return []
    if surface == "img2img" and adetailer.skip_img2img:
        return []
    return [unit for unit in adetailer.units if _is_adetailer_unit_active(unit)]


def _brings_own_controlnet(unit: NormalizedADetailerUnitRequest) -> bool:
    # Passthrough only repeats the primary units, which are counted by themselves.
    mode = str(unit.controlnet.mode or "none").strip().lower()
    return mode == "custom" and bool(str(unit.controlnet.model or "").strip())


def _repeats_controlnet(unit: NormalizedADetailerUnitRequest) -> bool:
    return str(unit.controlnet.mode or "none").strip().lower() == "passthrough"


def _module_name(value: object) -> str:
    return str(value or "none").strip().lower()


def _overrides_checkpoint(unit: NormalizedADetailerUnitRequest) -> bool:
    return bool(unit.use_checkpoint and unit.checkpoint_name and unit.checkpoint_name != _SAME_CHECKPOINT)


def _resolve_active_features(
    *,
    hires_enabled: bool,
    controlnet_unit_count: int,
    detail_units: list[NormalizedADetailerUnitRequest],
) -> tuple[str, ...]:
    active: list[str] = []
    if hires_enabled:
        active.append(HIRES)
    if controlnet_unit_count or any(_brings_own_controlnet(unit) for unit in detail_units):
        active.append(CONTROLNET)
    if detail_units:
        active.append(ADETAILER)
    return tuple(active)


def _join_labels(labels: list[str]) -> str:
    if len(labels) == 1:
        return labels[0]
    return f"{', '.join(labels[:-1])} and {labels[-1]}"


def _ensure_supported(
    entry: ModelFamilyRegistryEntry,
    *,
    surface: str,
    hires_enabled: bool,
    controlnet_unit_count: int,
    primary_controlnet_module: str,
    adetailer: NormalizedADetailerRequest | None,
) -> None:
    ensure_surface_supported(entry, surface)
    detail_units = _adetailer_units_that_run(adetailer, surface=surface)
    active = _resolve_active_features(
        hires_enabled=hires_enabled,
        controlnet_unit_count=controlnet_unit_count,
        detail_units=detail_units,
    )
    unsupported = [
        label for name, label in _FEATURE_LABELS if name in active and name not in entry.supported_adjuncts
    ]
    if unsupported:
        raise ValueError(f"{_join_labels(unsupported)} not available with {entry.title}.")
    if entry.controlnet_unit_limit and controlnet_unit_count > entry.controlnet_unit_limit:
        raise ValueError(f"{entry.title} ControlNet currently supports exactly one enabled unit.")
    if entry.id == _PATCH_CONTROLNET_PROFILE:
        if any(_brings_own_controlnet(unit) for unit in detail_units):
            raise ValueError(f"ADetailer cannot use its own ControlNet model on {entry.title}.")
        repeats = any(_repeats_controlnet(unit) for unit in detail_units)
        if repeats and controlnet_unit_count and "canny" not in primary_controlnet_module:
            raise ValueError(f"ADetailer can repeat only a Canny ControlNet on {entry.title}.")
    # A unit's own model needs a loader: only a profile that names the folder it loads from has one.
    if not entry.adetailer_checkpoint_category and any(_overrides_checkpoint(unit) for unit in detail_units):
        raise ValueError(f"ADetailer checkpoint override is not available with {entry.title}.")


def ensure_surface_supported(entry: ModelFamilyRegistryEntry, surface: str) -> None:
    if surface == "txt2img" and entry.image_edit_profile:
        raise ValueError(f"{entry.title} is an image-edit model. Use it in Img2Img.")


def _surface_of(request: NormalizedTxt2ImgRequest | NormalizedImg2ImgRequest) -> str:
    return "img2img" if isinstance(request, NormalizedImg2ImgRequest) else "txt2img"


def _enabled_unit_count(request: NormalizedTxt2ImgRequest | NormalizedImg2ImgRequest) -> int:
    return sum(1 for unit in request.controlnet_units if unit.enabled)


def resolve_active_features(
    request: NormalizedTxt2ImgRequest | NormalizedImg2ImgRequest,
) -> tuple[str, ...]:
    """Return the features this request actually puts into the workflow."""
    return _resolve_active_features(
        hires_enabled=request.hires_enabled,
        controlnet_unit_count=_enabled_unit_count(request),
        detail_units=_adetailer_units_that_run(request.adetailer, surface=_surface_of(request)),
    )


def ensure_request_supported(request: NormalizedTxt2ImgRequest | NormalizedImg2ImgRequest) -> None:
    """Refuse a normalized request that uses something its profile does not support."""
    enabled_units = [unit for unit in request.controlnet_units if unit.enabled]
    _ensure_supported(
        get_model_family_registry_entry(request.profile),
        surface=_surface_of(request),
        hires_enabled=request.hires_enabled,
        controlnet_unit_count=_enabled_unit_count(request),
        primary_controlnet_module=_module_name(enabled_units[0].module if enabled_units else None),
        adetailer=request.adetailer,
    )


def ensure_xyz_request_supported(
    base_request: dict[str, object],
    *,
    mode: str,
    axis_ids: Iterable[str],
) -> None:
    """Apply the same rules to an XYZ Plot base request and its axes, before anything is stored.

    This reads only what the rules need. The full normalizer cannot be used here: it needs a source
    image that an estimate may not have yet, and it stores uploaded image data.
    """
    profile = get_parity_profile(
        normalize_option_label(base_request.get("profile", "sd15"), "profile", max_length=32)
    )
    entry = get_model_family_registry_entry(profile.id)
    hires_enabled = coerce_bool(base_request.get("hires_enabled", False), "hires_enabled") or any(
        axis_id in _HIRES_AXIS_IDS for axis_id in axis_ids
    )
    raw_units, _ = select_controlnet_unit_payloads(
        base_request,
        feature_enabled=is_controlnet_enabled(),
        alias_enabled=is_controlnet_alias_enabled(),
    )
    enabled_units = [
        raw_unit
        for index, raw_unit in enumerate(raw_units)
        if isinstance(raw_unit, dict) and read_controlnet_unit_enabled(raw_unit, index)
    ]
    controlnet_unit_count = len(enabled_units)
    adetailer = None
    if base_request.get("adetailer"):
        adetailer = normalize_adetailer_payload(
            base_request,
            profile_id=entry.id,
            surface=mode,
            strict_inventory_match=False,
            primary_controlnet_unit_count=controlnet_unit_count,
        )
    _ensure_supported(
        entry,
        surface=mode,
        hires_enabled=hires_enabled,
        controlnet_unit_count=controlnet_unit_count,
        # The same two keys, in the same order, as the normalizer reads.
        primary_controlnet_module=_module_name(
            enabled_units[0].get("module", enabled_units[0].get("preprocessor")) if enabled_units else None
        ),
        adetailer=adetailer,
    )
