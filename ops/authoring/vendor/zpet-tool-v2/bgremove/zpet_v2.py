"""Generic ``.zpet`` package assembly (manifest v3/v4) and canonical validation handoff.

ZP-2026-0152: the supported path from already-transparent images to an
installable package without a local generation service and without a
hand-written manifest.

Two responsibilities live here:

1. The shared v2 manifest building blocks (bounded interaction profile,
   trigger bindings, action routes, portable action groups, deterministic
   archive writer). ``bgremove.hatch`` imports the same functions so the
   hatch pipeline and the generic assembler can never drift into two
   different v2 dialects.
2. The authoring-config driven assembler (``assemble_run``). It performs
   author-input checks only (slots, files, config schema, version
   consistency); package legality is never re-derived in Python. After
   writing the archive it hands the exact bytes to the canonical Node
   validation adapter (``contracts/zpet-canonical-validation.v1.json`` in the
   main repository) and treats that versioned result as the only success
   judgment.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from bgremove import __version__ as TOOL_VERSION
from bgremove import zpet as zpet_v1

_INTERACTION_CONTRACT_PATH = Path(__file__).resolve().parent / "contracts" / "hatch-interaction-profile.v2.json"
_INTERACTION_CONTRACT = json.loads(_INTERACTION_CONTRACT_PATH.read_text(encoding="utf-8"))

PACKAGE_FORMAT = "zpet"
PACKAGE_VERSION = 3
CLIP_PACKAGE_VERSION = 4
SUPPORTED_PACKAGE_VERSIONS = (PACKAGE_VERSION, CLIP_PACKAGE_VERSION)
# The open package bounds materials per package, not per group: one free-activity
# group may hold a whole sticker pool, so the per-group cap follows the package cap.
MAX_MATERIALS_PER_PACKAGE = 128
MAX_MATERIALS_PER_ACTION_GROUP = MAX_MATERIALS_PER_PACKAGE
IDLE_MOTION_STYLES = {"sway", "vertical"}
# An author who says nothing gets upright vertical breathing. Only an explicit
# "sway" keeps the legacy omission from the package suite block.
DEFAULT_IDLE_MOTION_STYLE = "vertical"
_MISSING = object()
PACKAGE_SUPPORTED_ACTION_GROUP_SLOTS = {
    "idle": "idle",
    "working": "working",
    "rest-phone": "free-activity",
    "rest-tiptoe": "free-activity",
    "rest-popsicle": "free-activity",
    "rest-looking": "free-activity",
    "feedback-head-pat": "user-feedback",
    "feedback-shy": "user-feedback",
    "feedback-phone-call": "user-feedback",
    "feedback-thinking": "user-feedback",
    "expression": "expression",
    "expression-singing": "expression",
    "expression-crying": "expression",
    "expression-angry": "expression",
    "expression-happy": "expression",
    "expression-sleepy": "expression",
    "expression-smug": "expression",
    "expression-confused": "expression",
}
# Canonical trigger token order shared with the app's PET_TRIGGER_TOKENS.
PACKAGE_TRIGGER_TOKEN_ORDER = (
    "pet-click.head",
    "pet-click.body",
    "context-menu.feedback",
    "scheduler.free-activity",
    "ai.action.expression",
    "ai.action.expression-singing",
    "ai.action.expression-crying",
    "ai.action.expression-angry",
    "ai.action.expression-happy",
    "ai.action.expression-sleepy",
    "ai.action.expression-smug",
    "ai.action.expression-confused",
    "ai.expression.happy",
    "ai.expression.shy",
    "ai.presence.thinking",
    "ai.presence.working",
)
# Base hatch bindings when no interaction profile is provided. Tokens whose
# default target has no generated slot (ai.presence.thinking) stay unbound.
BASE_TRIGGER_BINDINGS = {
    "pet-click.head": "feedback-head-pat",
    "pet-click.body": "feedback-shy",
    "context-menu.feedback": "feedback-phone-call",
    "ai.action.expression": "expression",
    "ai.action.expression-singing": "expression-singing",
    "ai.action.expression-crying": "expression-crying",
    "ai.action.expression-angry": "expression-angry",
    "ai.action.expression-happy": "expression-happy",
    "ai.action.expression-sleepy": "expression-sleepy",
    "ai.action.expression-smug": "expression-smug",
    "ai.action.expression-confused": "expression-confused",
    "ai.expression.happy": "expression-happy",
    "ai.expression.shy": "feedback-shy",
    "ai.presence.working": "working",
}
DEFAULT_FREE_ACTIVITY_POOL = ("rest-phone", "rest-tiptoe", "rest-popsicle")
# Bounded role-aware interaction profile vocabulary (ZP-2026-0083). Click
# routes map to existing single-image-suite action groups so a profile can
# only re-route, never invent slots.
INTERACTION_PROFILE_KEYS = tuple(_INTERACTION_CONTRACT["keys"])
INTERACTION_PROFILE_VERSION = int(_INTERACTION_CONTRACT["version"])
INTERACTION_RELATIONSHIP_MAX_CHARS = int(_INTERACTION_CONTRACT["relationshipMaxChars"])
INTERACTION_FREE_ACTIVITY_MAX_ITEMS = int(_INTERACTION_CONTRACT["freeActivityMaxItems"])
INTERACTION_ROUTE_CHOICES = tuple(_INTERACTION_CONTRACT["routeChoices"])
INTERACTION_ROUTE_TARGETS = {
    "greet": "idle",
    "observe": "rest-looking",
    "head-pat": "feedback-head-pat",
    "shy": "feedback-shy",
    "phone-call": "feedback-phone-call",
    "angry": "expression-angry",
    "confused": "expression-confused",
    "smug": "expression-smug",
    "none": None,
}
# The v2 profile deliberately accepts action-group ids declared by the plan;
# there is no closed enum to mirror here.  Keep the exported constant for
# callers of the legacy module, but do not use it as an allow-list.
INTERACTION_FREE_ACTIVITY_CHOICES = tuple(_INTERACTION_CONTRACT.get("freeActivityChoices", ()))
INTERACTION_FORBIDDEN_STATE_CHOICES = tuple(_INTERACTION_CONTRACT["forbiddenStateChoices"])
INTERACTION_FORBIDDEN_STATE_TOKENS = {
    "shy": ("ai.expression.shy",),
    "star-eyes": ("ai.action.expression",),
    "singing": ("ai.action.expression-singing",),
    "crying": ("ai.action.expression-crying",),
    "angry": ("ai.action.expression-angry",),
    "happy": ("ai.action.expression-happy", "ai.expression.happy"),
    "sleepy": ("ai.action.expression-sleepy",),
    "smug": ("ai.action.expression-smug",),
    "confused": ("ai.action.expression-confused",),
}
# A click route cannot demand a state the same profile forbids.
INTERACTION_ROUTE_STATE_CONFLICTS = dict(_INTERACTION_CONTRACT["routeStateConflicts"])

AUTHORING_CONFIG_FORMAT = "zpet-authoring-config"
AUTHORING_CONFIG_VERSION = 1
ASSEMBLE_REPORT_FORMAT = "zpet-assemble-report"
ASSEMBLE_REPORT_VERSION = 1
CANONICAL_VALIDATION_FORMAT = "zpet-canonical-validation"
CANONICAL_VALIDATION_VERSION = 1
DEFAULT_FREE_ACTIVITY_DELAY_MS = 20000
DEFAULT_FREE_ACTIVITY_DELAY_JITTER_MS = 2000
VERSION_IN_FILENAME_RE = re.compile(r"-v([0-9A-Za-z.+-]+)$")
CANONICAL_VALIDATOR_ENV = "ZPET_CANONICAL_VALIDATOR"
NODE_ENV = "ZPET_NODE"


class ZpetAssembleError(ValueError):
    """Author-input or canonical-validation failure with a stable code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def validate_interaction_profile(value: Any) -> dict[str, Any]:
    """Validate a bounded role-aware interaction profile.

    Returns the normalized profile (only the provided keys). Raises
    ValueError for unknown fields, overlong text, unknown enum values,
    duplicates, or a route that demands a state the profile also forbids.
    """
    if not isinstance(value, dict):
        raise ValueError("Interaction profile must be an object")
    unknown_keys = sorted(set(value) - set(INTERACTION_PROFILE_KEYS))
    if unknown_keys:
        raise ValueError(f"Interaction profile has unknown fields: {', '.join(unknown_keys)}")

    normalized: dict[str, Any] = {}

    relationship = value.get("relationship")
    if "relationship" in value:
        if not isinstance(relationship, str):
            raise ValueError("Interaction profile relationship must be a string")
        text = re.sub(r"[ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+", " ", relationship).strip(" ")
        if len(text) > INTERACTION_RELATIONSHIP_MAX_CHARS:
            raise ValueError("Interaction profile relationship is too long")
        if any(ord(character) < 32 or 127 <= ord(character) <= 159 for character in relationship):
            raise ValueError("Interaction profile relationship contains control characters")
        if any(fragment in text.lower() for fragment in _INTERACTION_CONTRACT["sensitiveText"]):
            raise ValueError("Interaction profile relationship contains sensitive text")
        if text:
            normalized["relationship"] = text

    forbidden_states_raw = value.get("forbiddenStates")
    forbidden_states: list[str] = []
    if "forbiddenStates" in value:
        if not isinstance(forbidden_states_raw, list) or not forbidden_states_raw:
            raise ValueError("Interaction profile forbiddenStates must be a non-empty array")
        if len(forbidden_states_raw) > len(INTERACTION_FORBIDDEN_STATE_CHOICES):
            raise ValueError("Interaction profile forbiddenStates has too many entries")
        for state in forbidden_states_raw:
            if not isinstance(state, str) or state not in INTERACTION_FORBIDDEN_STATE_CHOICES:
                raise ValueError(f"Interaction profile forbidden state is not supported: {state}")
            if state in forbidden_states:
                raise ValueError(f"Interaction profile forbidden state is duplicated: {state}")
            forbidden_states.append(state)
        normalized["forbiddenStates"] = forbidden_states

    for click_field in ("upperBodyClick", "lowerBodyClick"):
        route = value.get(click_field)
        if click_field not in value:
            continue
        if not isinstance(route, str) or route not in INTERACTION_ROUTE_CHOICES:
            raise ValueError(f"Interaction profile {click_field} is not a supported route: {route}")
        conflict_state = INTERACTION_ROUTE_STATE_CONFLICTS.get(route)
        if conflict_state is not None and conflict_state in forbidden_states:
            raise ValueError(
                f"Interaction profile {click_field} routes to '{route}' while '{conflict_state}' is forbidden"
            )
        normalized[click_field] = route

    free_activity_raw = value.get("freeActivity")
    if "freeActivity" in value:
        if not isinstance(free_activity_raw, list):
            raise ValueError("Interaction profile freeActivity must be an array of action group ids")
        if len(free_activity_raw) > INTERACTION_FREE_ACTIVITY_MAX_ITEMS:
            raise ValueError("Interaction profile freeActivity has too many entries")
        free_activity: list[str] = []
        for behavior in free_activity_raw:
            if not isinstance(behavior, str) or not behavior.strip() or not zpet_v1.is_safe_asset_id(behavior.strip()):
                raise ValueError(f"Interaction profile free activity must be a safe action group id: {behavior}")
            behavior = behavior.strip()
            if behavior in free_activity:
                raise ValueError(f"Interaction profile free activity is duplicated: {behavior}")
            free_activity.append(behavior)
        normalized["freeActivity"] = free_activity

    if not normalized:
        raise ValueError("Interaction profile must set at least one field")
    return normalized


def effective_interaction_bindings(
    profile: dict[str, Any] | None,
) -> tuple[dict[str, str | None], tuple[str, ...]]:
    """Apply a validated profile over the base hatch bindings.

    Returns (token -> action group id or None, free-activity pool slots).
    Unbound tokens (route "none" or a forbidden state) map to None and
    produce no package route.
    """
    bindings: dict[str, str | None] = dict(BASE_TRIGGER_BINDINGS)
    pool = DEFAULT_FREE_ACTIVITY_POOL
    if not profile:
        return bindings, pool

    for click_field, token in (("upperBodyClick", "pet-click.head"), ("lowerBodyClick", "pet-click.body")):
        route = profile.get(click_field)
        if route is None:
            continue
        bindings[token] = INTERACTION_ROUTE_TARGETS[route]

    free_activity = profile.get("freeActivity")
    if isinstance(free_activity, list):
        pool = tuple(free_activity)

    for state in profile.get("forbiddenStates") or []:
        for token in INTERACTION_FORBIDDEN_STATE_TOKENS.get(str(state), ()):
            bindings[token] = None

    return bindings, pool


def derive_action_routes(
    *,
    bindings: dict[str, str | None],
    pool: tuple[str, ...],
    available_group_ids: set[str],
) -> list[dict[str, Any]]:
    """Derive .zpet v2 actionRoutes from effective bindings."""
    routes: list[dict[str, Any]] = []
    for token in PACKAGE_TRIGGER_TOKEN_ORDER:
        if token == "scheduler.free-activity":
            pool_groups = [slot for slot in pool if slot in available_group_ids]
            if not pool_groups:
                continue
            routes.append(
                {
                    "id": f"route:{token}",
                    "trigger": {"token": token},
                    "selection": {
                        "type": "pool",
                        "actionGroupIds": pool_groups,
                        "policy": "shuffle-bag",
                        "avoidImmediateRepeat": True,
                    },
                    "completion": {"type": "return", "target": "idle"},
                }
            )
            continue

        target = bindings.get(token)
        if target is None or target not in available_group_ids:
            continue
        return_target = "idle" if token in ("ai.presence.working",) else "previous"
        routes.append(
            {
                "id": f"route:{token}",
                "trigger": {"token": token},
                "selection": {"type": "single", "actionGroupId": target},
                "completion": {"type": "return", "target": return_target},
            }
        )
    return routes


def derive_group_trigger_refs(
    *,
    routes: list[dict[str, Any]],
    groups: list[dict[str, Any]],
) -> None:
    """Backfill each group's behavior.trigger.triggerRef from its routes."""
    route_token_by_group: dict[str, str] = {}
    for route in routes:
        target_ids = (
            [route["selection"]["actionGroupId"]]
            if route["selection"]["type"] == "single"
            else list(route["selection"]["actionGroupIds"])
        )
        for target_id in target_ids:
            route_token_by_group.setdefault(str(target_id), str(route["trigger"]["token"]))
    for group in groups:
        group["behavior"]["trigger"]["triggerRef"] = route_token_by_group.get(str(group["id"]))


def portable_action_group(slot_id: str, state_group_id: str, asset_id: str) -> dict[str, Any]:
    return {
        "id": slot_id,
        "source": "imported",
        "lifecycle": {"state": "active"},
        "display": {},
        "behavior": {
            "stateGroupId": state_group_id,
            "trigger": {"triggerRef": None},
            "motion": {"selectedAppliedActionId": None},
            "duration": {"type": "fixed", "durationMs": 5000},
            "returnTarget": {"type": "idle"},
        },
        "visual": {
            "slotRef": slot_id,
            "materialPool": {
                "materials": [
                    {
                        "id": f"material-{asset_id}",
                        "assetRef": {"type": "package", "assetId": asset_id},
                        "enabled": True,
                    }
                ]
            },
        },
    }


def portable_action_group_from_plan(
    group: dict[str, Any],
    materials: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build one canonical v3-compatible portable group from a Hatch plan."""
    behavior = group["behavior"]
    visual = group["visual"]
    return {
        "id": group["id"],
        "source": "imported",
        "lifecycle": {"state": "active"},
        "display": {key: value for key, value in group["display"].items() if value},
        "behavior": {
            "stateGroupId": behavior["stateGroupId"],
            "trigger": {"triggerRef": None},
            "motion": dict(behavior["motion"]),
            "duration": dict(behavior["duration"]),
            "returnTarget": dict(behavior["returnTarget"]),
        },
        "visual": {
            "slotRef": visual["slotRef"],
            "materialPool": {
                "materials": materials,
            },
        },
    }


def build_v2_suite(
    *,
    suite_name: str,
    slot_asset_ids: dict[str, str],
    gallery_names: dict[str, str],
    original_names: dict[str, str],
    interaction_profile: dict[str, Any] | None,
    planned_groups: list[dict[str, Any]] | None = None,
    planned_routes: list[dict[str, Any]] | None = None,
    idle_motion_style: str | None = None,
    package_version: int = PACKAGE_VERSION,
) -> dict[str, Any]:
    """Build the portable v2 suite block shared by hatch and the assembler.

    Routes are derived from the effective bindings; the optional
    interactionProfile provenance summary is added by the caller because its
    origin vocabulary ("hatch-profile" / "hatch-default") belongs to the hatch
    pipeline contract. ``idle_motion_style=None`` means the author did not
    choose and yields ``DEFAULT_IDLE_MOTION_STYLE``; ``"sway"`` omits the field.
    """
    if idle_motion_style is None:
        idle_motion_style = DEFAULT_IDLE_MOTION_STYLE
    else:
        idle_motion_style = validate_idle_motion_style(idle_motion_style)
    appearance_refs: dict[str, Any] = {}
    groups: list[dict[str, Any]] = []

    if planned_groups is not None:
        for group in planned_groups:
            group_materials = group.get("_resolvedMaterials", [])
            groups.append(portable_action_group_from_plan(group, group_materials))
    for slot_id, asset_id in slot_asset_ids.items():
        appearance_refs[slot_id] = {"type": "package", "assetId": asset_id}
        state_group_id = PACKAGE_SUPPORTED_ACTION_GROUP_SLOTS.get(slot_id)
        if planned_groups is None and state_group_id is not None:
            groups.append(portable_action_group(slot_id, state_group_id, asset_id))

    available_group_ids = set(slot_asset_ids)
    if planned_groups is not None:
        planned_ids = {group["id"] for group in planned_groups}
        profile_pool = interaction_profile.get("freeActivity") if interaction_profile else None
        free_ids = [
            group["id"] for group in planned_groups
            if group["behavior"]["stateGroupId"] == "free-activity"
        ]
        pool = list(profile_pool) if profile_pool is not None else free_ids
        unknown = [group_id for group_id in pool if group_id not in planned_ids]
        if unknown:
            raise ValueError(f"freeActivity references unknown action groups: {', '.join(unknown)}")
        routes = list(planned_routes or [])
        if pool:
            routes.append({
                "id": "route:scheduler.free-activity",
                "trigger": {"token": "scheduler.free-activity"},
                "selection": {
                    "type": "pool",
                    "actionGroupIds": pool,
                    "policy": "shuffle-bag",
                    "avoidImmediateRepeat": True,
                },
                "completion": {"type": "return", "target": "idle"},
            })
        available_group_ids = planned_ids
    else:
        bindings, pool = effective_interaction_bindings(interaction_profile)
        routes = derive_action_routes(
            bindings=bindings,
            pool=pool,
            available_group_ids=available_group_ids,
        )
    derive_group_trigger_refs(routes=routes, groups=groups)

    gallery_items = [
        {
            "id": f"gallery-{asset_id}",
            "name": gallery_names.get(slot_id, slot_id),
            "originalImageName": original_names.get(slot_id, slot_id),
            "userImageName": "",
            "assetRef": {"type": "package", "assetId": asset_id},
        }
        for slot_id, asset_id in slot_asset_ids.items()
    ]

    suite: dict[str, Any] = {
        "name": suite_name,
        "schedulerConfig": {
            "freeActivityDelayMs": DEFAULT_FREE_ACTIVITY_DELAY_MS,
            "freeActivityDelayJitterMs": DEFAULT_FREE_ACTIVITY_DELAY_JITTER_MS,
        },
        "appearanceRefs": appearance_refs,
        "actionGroups": {"version": 2, "groups": groups},
        "actionRoutes": {"version": 1, "routes": routes},
        "galleryItems": gallery_items,
    }
    if idle_motion_style == "vertical":
        suite["idleMotionStyle"] = idle_motion_style
    return suite


def validate_idle_motion_style(value: Any = _MISSING, *, field: str = "idleMotionStyle") -> str | None:
    """Validate the optional suite idle-motion choice from authoring input."""
    if value is _MISSING:
        return None
    if not isinstance(value, str) or value not in IDLE_MOTION_STYLES:
        allowed = ", ".join(sorted(IDLE_MOTION_STYLES))
        raise ValueError(f"{field} must be one of: {allowed}")
    return value


def interaction_profile_summary(profile: dict[str, Any] | None, *, origin: str) -> dict[str, Any]:
    """Hatch-vocabulary provenance summary for the manifest suite block."""
    return {
        "origin": origin,
        **({"relationship": profile["relationship"]} if profile and profile.get("relationship") else {}),
        **({"freeActivity": list(profile["freeActivity"])} if profile and "freeActivity" in profile else {}),
        **({"forbiddenStates": list(profile["forbiddenStates"])} if profile and profile.get("forbiddenStates") else {}),
    }


def write_v2_archive(output_path: Path, manifest: dict[str, Any], entries: dict[str, bytes]) -> None:
    """Deterministically write a v2 archive: manifest first, sorted assets."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output_path, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
        fixed_entries = [("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n")]
        fixed_entries.extend((archive_path, entries[archive_path]) for archive_path in sorted(entries))
        for archive_path, payload in fixed_entries:
            # Fixed timestamps keep builds from the same inputs byte-identical,
            # matching the v1 writer; writestr(str, ...) would stamp now().
            info = zipfile.ZipInfo(archive_path)
            info.date_time = (1980, 1, 1, 0, 0, 0)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, payload)


def write_package_archive(
    *,
    output_path: Path,
    manifest: dict[str, Any],
    asset_paths: dict[str, Path],
    preview_path: Path | None = None,
) -> None:
    entries = {
        str(manifest["assets"][asset_id]["path"]): path.read_bytes()
        for asset_id, path in asset_paths.items()
    }
    if preview_path is not None and preview_path.exists():
        entries["thumbnails/preview.webp"] = preview_path.read_bytes()
    write_v2_archive(output_path, manifest, entries)


def package_v2_directory(source_dir: Path, output: Path, *, overwrite: bool = False) -> dict[str, Any]:
    """Re-zip a hand-authored v3/v4 directory without local legality judgment.

    Path safety and read budgets come from the shared v1 directory reader;
    whether the package is actually installable stays with the canonical
    validation gate the CLI runs right after this write.
    """
    source = source_dir.expanduser().resolve()
    output = output.expanduser().resolve()
    if not source.is_dir():
        raise ZpetAssembleError("invalid-source", f"package source is not a directory: {source}")
    header = read_manifest_header(source)
    if not header or header.get("format") != PACKAGE_FORMAT or header.get("version") not in SUPPORTED_PACKAGE_VERSIONS:
        raise ZpetAssembleError("invalid-source", "source directory must contain a .zpet v3/v4 manifest.json")
    if output.exists() and not overwrite:
        raise ZpetAssembleError("output-exists", f"Output already exists: {output}")
    entries = zpet_v1.read_directory_entries(source)
    try:
        manifest = json.loads(entries["manifest.json"].decode("utf-8"), object_pairs_hook=_unique_keys)
    except (KeyError, ValueError) as exc:
        raise ZpetAssembleError("invalid-source", f"manifest.json is not readable JSON: {exc}") from exc
    write_v2_archive(output, manifest, {path: data for path, data in entries.items() if path != "manifest.json"})
    assets = manifest.get("assets")
    return {
        "manifest": manifest,
        "output": str(output),
        "assetCount": len(assets) if isinstance(assets, dict) else 0,
    }


def read_manifest_header(source: Path) -> dict[str, Any] | None:
    """Read only the manifest object (no package judgment) to route CLI input."""
    source = source.expanduser().resolve()
    if source.is_dir():
        manifest_path = source / "manifest.json"
        if not manifest_path.is_file() or manifest_path.stat().st_size > zpet_v1.MANIFEST_MAX_BYTES:
            return None
        data = manifest_path.read_bytes()
    elif source.is_file():
        try:
            with zipfile.ZipFile(source) as archive:
                name = "manifest.json" if "manifest.json" in archive.namelist() else None
                if name is None or archive.getinfo(name).file_size > zpet_v1.MANIFEST_MAX_BYTES:
                    return None
                data = archive.read(name)
        except zipfile.BadZipFile:
            return None
    else:
        return None
    if len(data) > zpet_v1.MANIFEST_MAX_BYTES:
        return None
    try:
        manifest = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return manifest if isinstance(manifest, dict) else None


@dataclass(frozen=True)
class AssembleOptions:
    config_path: Path
    output: Path
    report_path: Path | None = None
    overwrite: bool = False
    canonical_validator: Path | None = None
    node: str | None = None
    skip_canonical_validation: bool = False


@dataclass(frozen=True)
class AssembleResult:
    report: dict[str, Any]
    output: Path


def _resolve_image_path(config_dir: Path, value: Any, *, label: str) -> Path:
    if not isinstance(value, str) or not value.strip():
        raise ZpetAssembleError("invalid-config", f"{label} must be a non-empty image path")
    candidate = Path(value.strip()).expanduser()
    return candidate if candidate.is_absolute() else (config_dir / candidate)


def _load_image_slot(config_dir: Path, value: Any, *, label: str) -> tuple[Path, bytes, str]:
    path = _resolve_image_path(config_dir, value, label=label)
    if not path.is_file():
        raise ZpetAssembleError("image-not-found", f"image for {label} does not exist: {path}")
    suffix = path.suffix.lower()
    if suffix not in {".png", ".webp"}:
        raise ZpetAssembleError("unsupported-image", f"image for {label} must be .png or .webp: {path}")
    if path.stat().st_size > zpet_v1.ASSET_MAX_BYTES:
        raise ZpetAssembleError("asset-too-large", f"image for {label} exceeds 8 MiB")
    data = path.read_bytes()
    mime = "image/png" if suffix == ".png" else "image/webp"
    if not data or zpet_v1.read_image_dimensions(data, mime) is None:
        raise ZpetAssembleError("invalid-image", f"image for {label} is not a readable PNG/WebP payload: {path}")
    return path, data, mime


def _validate_scheduler_config(value: Any) -> dict[str, int]:
    if value is None:
        return {
            "freeActivityDelayMs": DEFAULT_FREE_ACTIVITY_DELAY_MS,
            "freeActivityDelayJitterMs": DEFAULT_FREE_ACTIVITY_DELAY_JITTER_MS,
        }
    if not isinstance(value, dict):
        raise ZpetAssembleError("invalid-config", "suite.schedulerConfig must be an object")
    delay = value.get("freeActivityDelayMs", DEFAULT_FREE_ACTIVITY_DELAY_MS)
    jitter = value.get("freeActivityDelayJitterMs", DEFAULT_FREE_ACTIVITY_DELAY_JITTER_MS)
    if not isinstance(delay, int) or delay <= 0 or not isinstance(jitter, int) or jitter < 0:
        raise ZpetAssembleError("invalid-config", "suite.schedulerConfig values must be positive integers")
    return {"freeActivityDelayMs": delay, "freeActivityDelayJitterMs": jitter}


_ACTION_GROUP_STATES = {"idle", "free-activity", "working", "user-feedback", "expression"}
_ACTION_GROUP_SLOTS = {
    "idle": {"idle"},
    "free-activity": {"free-activity"},
    "working": {"working"},
    "user-feedback": {"feedback-head-pat", "feedback-shy", "feedback-phone-call", "feedback-thinking"},
    "expression": {
        "expression", "expression-singing", "expression-crying", "expression-angry",
        "expression-happy", "expression-sleepy", "expression-smug", "expression-confused",
    },
}


def _normalize_authoring_action_groups(
    value: Any,
    asset_records: dict[str, dict[str, Any]],
    *,
    routes_value: Any,
    interaction_profile: dict[str, Any] | None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, str]]:
    """Resolve explicit authoring groups to the shared portable-suite input.

    Canonical package legality remains the Node validator's responsibility;
    this boundary only normalizes the authoring shape and resolves image refs.
    """
    if not isinstance(value, list) or not value or len(value) > 64:
        raise ValueError("actionGroups must be a non-empty array of at most 64 groups")
    group_ids: set[str] = set()
    normalized_groups: list[dict[str, Any]] = []
    appearance_assets: dict[str, str] = {}
    referenced_assets: set[str] = set()
    idle_count = 0
    material_count = 0

    for group in value:
        if not isinstance(group, dict) or set(group) - {"id", "display", "behavior", "visual"}:
            raise ValueError("Each actionGroups entry must contain only id, display, behavior, and visual")
        group_id = group.get("id")
        if not isinstance(group_id, str) or not zpet_v1.is_safe_asset_id(group_id) or group_id in group_ids:
            raise ValueError(f"actionGroups contains an invalid or duplicate id: {group_id}")
        group_ids.add(group_id)

        display = group.get("display", {})
        if not isinstance(display, dict) or set(display) - {"name", "description"}:
            raise ValueError(f"action group {group_id} display must contain only name and description")
        if any(key in display and not isinstance(display[key], str) for key in ("name", "description")):
            raise ValueError(f"action group {group_id} display values must be strings")

        behavior = group.get("behavior")
        if not isinstance(behavior, dict) or set(behavior) - {"stateGroupId", "trigger", "motion", "duration", "returnTarget"}:
            raise ValueError(f"action group {group_id} behavior is invalid")
        state = behavior.get("stateGroupId")
        if not isinstance(state, str) or state not in _ACTION_GROUP_STATES:
            raise ValueError(f"action group {group_id} has an unsupported stateGroupId")
        if state == "idle":
            idle_count += 1

        visual = group.get("visual")
        if not isinstance(visual, dict) or set(visual) - {"slotRef", "materials"}:
            raise ValueError(f"action group {group_id} visual is invalid")
        slot_ref = visual.get("slotRef")
        if not isinstance(slot_ref, str) or slot_ref not in _ACTION_GROUP_SLOTS[state]:
            raise ValueError(f"action group {group_id} has a slotRef incompatible with {state}")
        materials = visual.get("materials")
        if not isinstance(materials, list) or not materials or len(materials) > MAX_MATERIALS_PER_ACTION_GROUP:
            raise ValueError(
                f"action group {group_id} must declare 1 to {MAX_MATERIALS_PER_ACTION_GROUP} materials"
            )
        material_count += len(materials)
        if material_count > MAX_MATERIALS_PER_PACKAGE:
            raise ValueError(f"actionGroups may declare at most {MAX_MATERIALS_PER_PACKAGE} materials")

        normalized_materials: list[dict[str, Any]] = []
        material_ids: set[str] = set()
        first_enabled_asset: str | None = None
        for material in materials:
            if not isinstance(material, dict) or set(material) - {"id", "assetId", "label", "enabled", "clipRef"}:
                raise ValueError(f"action group {group_id} material is invalid")
            material_id = material.get("id")
            asset_id = material.get("assetId")
            if not isinstance(material_id, str) or not zpet_v1.is_safe_asset_id(material_id) or material_id in material_ids:
                raise ValueError(f"action group {group_id} contains an invalid or duplicate material id")
            if not isinstance(asset_id, str) or asset_id not in asset_records:
                raise ValueError(f"action group {group_id} material {material_id} references an unknown assetId: {asset_id}")
            material_ids.add(material_id)
            referenced_assets.add(asset_id)
            enabled = material.get("enabled", True)
            label = material.get("label", material_id)
            if not isinstance(enabled, bool) or not isinstance(label, str):
                raise ValueError(f"action group {group_id} material {material_id} label/enabled is invalid")
            if enabled and first_enabled_asset is None:
                first_enabled_asset = asset_id
            clip_ref = material.get("clipRef")
            if "clipRef" in material:
                if state != "free-activity" or slot_ref != "free-activity":
                    raise ValueError(f"Only free-activity materials can bind a clip: {group_id}/{material_id}")
                if (not isinstance(clip_ref, dict) or set(clip_ref) != {"id", "enabled"}
                        or not isinstance(clip_ref["id"], str) or not zpet_v1.is_safe_asset_id(clip_ref["id"])
                        or not isinstance(clip_ref["enabled"], bool)):
                    raise ValueError(f"Invalid clipRef for {group_id}/{material_id}")
            normalized_materials.append({
                "id": material_id,
                "assetRef": {"type": "package", "assetId": asset_id},
                "enabled": enabled,
                **({"label": label.strip()} if label.strip() else {}),
                **({"clipRef": dict(clip_ref)} if clip_ref else {}),
            })
        if state == "idle" and first_enabled_asset is None:
            raise ValueError("The idle action group must have at least one enabled material")
        if first_enabled_asset is not None:
            appearance_assets.setdefault(slot_ref, first_enabled_asset)

        trigger = behavior.get("trigger", {})
        motion = behavior.get("motion", {})
        duration = behavior.get("duration", {})
        return_target = behavior.get("returnTarget", {})
        if not isinstance(trigger, dict) or set(trigger) - {"triggerRef"}:
            raise ValueError(f"action group {group_id} trigger is invalid")
        if not isinstance(motion, dict) or set(motion) - {"selectedAppliedActionId"}:
            raise ValueError(f"action group {group_id} motion is invalid")
        if not isinstance(duration, dict) or set(duration) - {"type", "durationMs"}:
            raise ValueError(f"action group {group_id} duration is invalid")
        if not isinstance(return_target, dict) or set(return_target) - {"type"}:
            raise ValueError(f"action group {group_id} returnTarget is invalid")
        trigger_ref = trigger.get("triggerRef")
        if trigger_ref is not None and trigger_ref not in PACKAGE_TRIGGER_TOKEN_ORDER:
            raise ValueError(f"action group {group_id} triggerRef is unsupported")
        if trigger_ref is not None:
            raise ValueError(f"action group {group_id} trigger binding must be declared in actionRoutes")
        selected_action = motion.get("selectedAppliedActionId")
        if selected_action is not None and (not isinstance(selected_action, str) or len(selected_action) > 128):
            raise ValueError(f"action group {group_id} selectedAppliedActionId is invalid")
        duration_type = duration.get("type", "fixed")
        duration_ms = duration.get("durationMs", 5000)
        if duration_type != "fixed" or not isinstance(duration_ms, int) or isinstance(duration_ms, bool) or not 0 <= duration_ms <= 300000:
            raise ValueError(f"action group {group_id} duration is invalid")
        return_type = return_target.get("type", "idle")
        if not isinstance(return_type, str) or return_type not in {"idle", "previous"}:
            raise ValueError(f"action group {group_id} return target is invalid")

        normalized_groups.append({
            "id": group_id,
            "display": dict(display),
            "behavior": {
                "stateGroupId": state,
                "trigger": {"triggerRef": trigger_ref},
                "motion": {"selectedAppliedActionId": selected_action},
                "duration": {"type": "fixed", "durationMs": duration_ms},
                "returnTarget": {"type": return_type},
            },
            "visual": {"slotRef": slot_ref, "materials": normalized_materials},
            "_resolvedMaterials": normalized_materials,
        })

    if idle_count != 1:
        raise ValueError("actionGroups must declare exactly one idle group")

    free_group_ids = {
        group["id"] for group in normalized_groups
        if group["behavior"]["stateGroupId"] == "free-activity"
    }
    if interaction_profile is not None:
        unsupported = set(interaction_profile) - {"relationship", "freeActivity"}
        if unsupported:
            raise ValueError(
                "Explicit actionGroups use actionRoutes for click/AI bindings; "
                f"interaction fields are unsupported here: {', '.join(sorted(unsupported))}"
            )
        selected_pool = interaction_profile.get("freeActivity")
        if selected_pool is not None:
            invalid_pool = [group_id for group_id in selected_pool if group_id not in free_group_ids]
            if invalid_pool:
                raise ValueError(f"interaction.freeActivity references undeclared free-activity groups: {', '.join(invalid_pool)}")

    routes = [] if routes_value is None else routes_value
    if not isinstance(routes, list) or len(routes) > 32:
        raise ValueError("actionRoutes must be an array with at most 32 routes")
    for route in routes:
        if not isinstance(route, dict) or not isinstance(route.get("trigger"), dict):
            raise ValueError("Each actionRoutes entry must have a trigger object")
        token = route["trigger"].get("token")
        if token not in PACKAGE_TRIGGER_TOKEN_ORDER or token == "scheduler.free-activity":
            raise ValueError("actionRoutes trigger token is unsupported; free-activity is derived from interaction.freeActivity")
        selection = route.get("selection")
        if not isinstance(selection, dict):
            raise ValueError("actionRoutes selection must be an object")
        targets = [selection.get("actionGroupId")] if selection.get("type") == "single" else selection.get("actionGroupIds")
        if not isinstance(targets, list) and selection.get("type") == "pool":
            raise ValueError("actionRoutes pool must declare actionGroupIds")
        if isinstance(targets, list) and not all(isinstance(target, str) and target in group_ids for target in targets):
            raise ValueError("actionRoutes references an undeclared action group")
        if selection.get("type") == "single" and (not targets or targets[0] not in group_ids):
            raise ValueError("actionRoutes references an undeclared action group")

    unused = sorted(set(asset_records) - referenced_assets)
    if unused:
        raise ValueError(f"Assets are not referenced by actionGroups materials: {', '.join(unused)}")
    return normalized_groups, routes, appearance_assets


def _unique_keys(items: list[tuple[str, Any]]) -> dict[str, Any]:
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def _clip_input(root: Path, value: Any, suffix: str) -> Path:
    if not isinstance(value, str) or not value or not zpet_v1.is_safe_entry_path(value):
        raise ValueError("A clip must use relative paths inside its authoring directory")
    path = root / value
    if (path.suffix.lower() != suffix or not path.is_file() or not path.resolve().is_relative_to(root.resolve())
            or any((root / parent).is_symlink() for parent in [Path(value), *Path(value).parents])):
        raise ValueError(f"Expected a local regular {suffix} file: {value}")
    return path


def _assemble_clips(
    raw: Any, config_dir: Path, suite: dict[str, Any], assets: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    """Resolve author paths and calculate budgets. Canonical remains the pixel and schema gate."""
    used = {
        material["clipRef"]["id"]
        for group in suite["actionGroups"]["groups"]
        for material in group["visual"]["materialPool"]["materials"]
        if "clipRef" in material
    }
    if raw is _MISSING and not used:
        return None
    if not isinstance(raw, dict) or not raw or set(raw) != used:
        raise ValueError("clips keys must match all material clipRef IDs, including disabled bindings")
    idle = assets[suite["appearanceRefs"]["idle"]["assetId"]]
    idle_hash = hashlib.sha256(idle["bytes"]).hexdigest()
    portrait_bytes = sum(record["size"] for record in assets.values())
    budget: dict[str, Any] = {
        "portraitCount": len(assets), "portraitBytes": portrait_bytes,
        "pageCount": 0, "pageBytes": 0, "frameCount": 0, "pagePixels": 0,
        "peakDecodedPageBytes": 0, "maskBytes": 0, "clips": [],
    }
    fields = {"kind", "width", "height", "fps", "columns", "rows", "frameCount", "pages", "alignment"}
    clips: dict[str, Any] = {}
    for clip_id, declaration in raw.items():
        root = config_dir
        if isinstance(declaration, str):
            descriptor = _clip_input(config_dir, declaration, ".json")
            if descriptor.stat().st_size > zpet_v1.MANIFEST_MAX_BYTES:
                raise ValueError(f"{clip_id}: clip descriptor is too large")
            root = descriptor.parent
            declaration = json.loads(descriptor.read_text(encoding="utf-8"), object_pairs_hook=_unique_keys)
        if not isinstance(declaration, dict) or not fields <= declaration.keys() <= fields | {"idleSha256", "entryIdleSha256"}:
            raise ValueError(f"{clip_id}: invalid clip descriptor fields")
        clip = dict(declaration)
        width, height, frames = clip["width"], clip["height"], clip["frameCount"]
        page_paths = clip["pages"]
        if (any(type(n) is not int or n <= 0 for n in (width, height, frames))
                or frames > 1440 or max(width * 3, height * 2) > zpet_v1.IMAGE_MAX_DIMENSION
                or (clip["fps"], clip["columns"], clip["rows"]) != (24, 3, 2)
                or not isinstance(page_paths, list) or len(page_paths) != (frames + 5) // 6):
            raise ValueError(f"{clip_id}: invalid frame dimensions, duration, playback or page count")
        alignment = clip["alignment"]
        if (not isinstance(alignment, dict) or set(alignment) != {"centerX", "baselineY", "scale"}
                or any(type(v) not in (int, float) for v in alignment.values())
                or not 0 <= alignment["centerX"] <= width or not 0 <= alignment["baselineY"] <= height
                or not 0 < alignment["scale"] <= 4):
            raise ValueError(f"{clip_id}: invalid alignment")
        if clip["kind"] == "idle":
            clip.setdefault("idleSha256", idle_hash)
            if not isinstance(clip["idleSha256"], str) or not re.fullmatch("[0-9a-f]{64}", clip["idleSha256"]):
                raise ValueError(f"{clip_id}: invalid idleSha256")
            if "entryIdleSha256" in clip:
                raise ValueError(f"{clip_id}: entryIdleSha256 requires a flip clip")
        elif clip["kind"] != "flip" or "idleSha256" in clip:
            raise ValueError(f"{clip_id}: invalid kind or idle binding")
        elif "entryIdleSha256" in clip:
            entry_hash = clip["entryIdleSha256"]
            if not isinstance(entry_hash, str) or not re.fullmatch("[0-9a-f]{64}", entry_hash):
                raise ValueError(f"{clip_id}: invalid entryIdleSha256")

        pixels = width * height * 6
        peak, mask_bytes = _clip_allocation(width, height, frames, len(page_paths))
        if len(assets) + len(page_paths) > zpet_v1.ASSET_MAX_COUNT:
            raise ValueError(f"{clip_id}: clip or package budget exceeded")
        pages = []
        page_bytes = 0
        for index, page in enumerate(page_paths):
            path = _clip_input(root, page, ".webp")
            _, data, mime = _load_image_slot(root, str(path), label=f"clips.{clip_id}.pages[{index}]")
            if zpet_v1.read_image_dimensions(data, mime) != (width * 3, height * 2):
                raise ValueError(f"{clip_id}: page {index} has the wrong dimensions")
            page_bytes += len(data)
            if portrait_bytes + budget["pageBytes"] + page_bytes > zpet_v1.TOTAL_ASSET_MAX_BYTES:
                raise ValueError(f"{clip_id}: package assets exceed 512 MiB")
            base = page_id = f"clip-{len(clips)}-{index}"
            suffix = 0
            while page_id in assets:
                suffix += 1
                page_id = f"{base}-{suffix}"
            assets[page_id] = {
                "path": f"assets/{page_id}.webp", "mime": mime, "size": len(data), "bytes": data,
            }
            pages.append(page_id)
        clips[clip_id] = {**clip, "pages": pages}
        budget["clips"].append({
            "id": clip_id, "kind": clip["kind"], "frameCount": frames, "pageCount": len(pages),
            "pageBytes": page_bytes, "pagePixels": pixels, "peakDecodedPageBytes": peak,
            "maskBytes": mask_bytes, "idleMatch": clip["idleSha256"] == idle_hash if clip["kind"] == "idle" else None,
        })
        budget["pageCount"] += len(pages)
        budget["pageBytes"] += page_bytes
        budget["pagePixels"] += pixels * len(pages)
        budget["frameCount"] += frames
        budget["maskBytes"] += mask_bytes
        budget["peakDecodedPageBytes"] = max(budget["peakDecodedPageBytes"], peak)
    suite["clips"] = clips
    budget["assetCount"] = len(assets)
    budget["assetBytes"] = portrait_bytes + budget["pageBytes"]
    return budget


def _clip_allocation(width: int, height: int, frames: int, page_count: int) -> tuple[int, int]:
    """Return decoded-page peak and full mask bytes for one clip."""
    page_pixels = width * height * 6
    peak_decoded_page_bytes = min(2, page_count) * page_pixels * 4
    mask_bytes = ((width * height + 7) // 8) * frames
    if peak_decoded_page_bytes > 64 * 1024**2 or mask_bytes > 64 * 1024**2:
        raise ValueError("clip exceeds its decoded-page or mask budget")
    return peak_decoded_page_bytes, mask_bytes


def _validate_persona(value: Any) -> dict[str, Any] | None:
    """Structure-check the author persona; canonical sanitize decides content."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ZpetAssembleError("invalid-config", "persona must be an object")
    persona: dict[str, Any] = {"schemaVersion": 1}

    identity = value.get("identity")
    if identity is not None:
        if not isinstance(identity, dict):
            raise ZpetAssembleError("invalid-config", "persona.identity must be an object")
        identity_out: dict[str, Any] = {}
        name = identity.get("name")
        if name is not None and not isinstance(name, str):
            raise ZpetAssembleError("invalid-config", "persona.identity.name must be a string")
        if name:
            identity_out["name"] = name
        short_description = identity.get("shortDescription")
        if short_description is not None and not isinstance(short_description, str):
            raise ZpetAssembleError("invalid-config", "persona.identity.shortDescription must be a string")
        if short_description:
            identity_out["shortDescription"] = short_description
        if identity_out:
            persona["identity"] = identity_out

    soul = value.get("soul")
    if soul is not None:
        if not isinstance(soul, dict):
            raise ZpetAssembleError("invalid-config", "persona.soul must be an object")
        soul_out: dict[str, Any] = {}
        personality = soul.get("personality")
        if personality is not None and not isinstance(personality, str):
            raise ZpetAssembleError("invalid-config", "persona.soul.personality must be a string")
        if personality and personality.strip():
            soul_out["personality"] = personality
        relationship = soul.get("relationshipToUser")
        if relationship is not None and not isinstance(relationship, str):
            raise ZpetAssembleError("invalid-config", "persona.soul.relationshipToUser must be a string")
        if relationship and relationship.strip():
            soul_out["relationshipToUser"] = relationship
        if soul_out:
            persona["soul"] = soul_out

    speech = value.get("speechStyle")
    if speech is not None:
        if not isinstance(speech, dict):
            raise ZpetAssembleError("invalid-config", "persona.speechStyle must be an object")
        speech_out: dict[str, Any] = {}
        tone = speech.get("tone")
        if tone is not None and not isinstance(tone, str):
            raise ZpetAssembleError("invalid-config", "persona.speechStyle.tone must be a string")
        speech_out["tone"] = tone or ""
        example_lines = speech.get("exampleLines")
        if example_lines is not None:
            if not isinstance(example_lines, list) or not all(isinstance(line, str) for line in example_lines):
                raise ZpetAssembleError("invalid-config", "persona.speechStyle.exampleLines must be an array of strings")
            if example_lines:
                speech_out["exampleLines"] = example_lines
        persona["speechStyle"] = speech_out

    if len(persona) == 1:
        return None
    if "soul" not in persona:
        persona["soul"] = {"personality": ""}
    if "identity" not in persona:
        persona["identity"] = {"name": ""}
    if "speechStyle" not in persona:
        persona["speechStyle"] = {"tone": ""}
    return persona


def _validate_knowledge(value: Any) -> dict[str, Any] | None:
    """Structure-check the author lore skill; canonical rules still decide."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ZpetAssembleError("invalid-config", "knowledge must be an object")
    text = value.get("text")
    if not isinstance(text, str) or not text.strip():
        raise ZpetAssembleError("invalid-config", "knowledge.text must be a non-empty string")
    knowledge: dict[str, Any] = {"schemaVersion": 1, "kind": "lore", "text": text}
    source = value.get("source")
    if source is not None:
        if not isinstance(source, str):
            raise ZpetAssembleError("invalid-config", "knowledge.source must be a string")
        if source.strip():
            knowledge["source"] = source.strip()
    spoiler_policy = value.get("spoilerPolicy")
    if spoiler_policy is not None:
        if spoiler_policy not in {"safe", "mixed", "full"}:
            raise ZpetAssembleError("invalid-config", "knowledge.spoilerPolicy must be safe, mixed or full")
        knowledge["spoilerPolicy"] = spoiler_policy
    return knowledge


def _validate_avatar_crop(value: Any) -> dict[str, float]:
    if not isinstance(value, dict):
        raise ZpetAssembleError("invalid-config", "avatar.crop must be an object")
    crop: dict[str, float] = {}
    for key in ("x", "y", "width", "height"):
        number = value.get(key)
        if not isinstance(number, (int, float)) or isinstance(number, bool) or not 0 <= number <= 1:
            raise ZpetAssembleError("invalid-config", f"avatar.crop.{key} must be a number within [0, 1]")
        crop[key] = float(number)
    if crop["width"] <= 0 or crop["height"] <= 0 or crop["x"] + crop["width"] > 1 + 1e-9 or crop["y"] + crop["height"] > 1 + 1e-9:
        raise ZpetAssembleError("invalid-config", "avatar.crop rectangle is empty or exceeds the image")
    return crop


def _check_version_in_filename(output: Path, version: str) -> None:
    match = VERSION_IN_FILENAME_RE.search(output.stem)
    if match and match.group(1) != version:
        raise ZpetAssembleError(
            "version-conflict",
            f"output filename embeds version '{match.group(1)}' but metadata.version is '{version}'",
        )


def _derive_package_id(name: str) -> str:
    """Slug from the package name; pure-CJK names fall back to a stable hash id.

    The canonical metadata.id pattern only allows [A-Za-z0-9._~-], so a name
    without ASCII letters cannot keep its text; a deterministic hash keeps the
    id stable across rebuilds of the same name.
    """
    derived = zpet_v1.create_metadata_id(name)
    if derived.startswith("legacy-"):
        derived = f"pet-{derived[len('legacy-'):]}"
    return derived


def _write_report(report_path: Path, report: dict[str, Any]) -> None:
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def resolve_canonical_command(
    *,
    canonical_validator: Path | str | None,
    node: str | None,
    skip: bool,
) -> tuple[list[str], Path] | None:
    """Resolve the canonical adapter command, or None when skipped."""
    if skip:
        return None
    validator_value = canonical_validator or os.environ.get(CANONICAL_VALIDATOR_ENV)
    if not validator_value:
        raise ZpetAssembleError(
            "canonical-validator-missing",
            "canonical validation is required; pass --canonical-validator <zpet-canonical-validate.mjs> "
            f"or set ${CANONICAL_VALIDATOR_ENV} (build it with `npm run build:authoring` in the z-pet repo); "
            "use --no-canonical-validation to explicitly produce an unvalidated candidate",
        )
    validator_path = Path(str(validator_value)).expanduser()
    if not validator_path.is_file():
        raise ZpetAssembleError("canonical-validator-missing", f"canonical validator does not exist: {validator_path}")
    node_value = node or os.environ.get(NODE_ENV) or "node"
    return [node_value, str(validator_path)], validator_path


def resolve_canonical_validator(options: AssembleOptions) -> tuple[list[str], Path] | None:
    return resolve_canonical_command(
        canonical_validator=options.canonical_validator,
        node=options.node,
        skip=options.skip_canonical_validation,
    )


def run_canonical_validator(
    command: list[str],
    package_path: Path,
    *,
    timeout_seconds: float = 180.0,
) -> dict[str, Any]:
    """Run the canonical adapter over one package and normalize its result.

    Returns {"status": "passed"|"failed"|"error", "issue": ..., "detail": ...}.
    The adapter's versioned JSON is the only legality judgment; anything the
    adapter fails to express becomes status "error", never "passed".
    """
    try:
        completed = subprocess.run(
            [*command, str(package_path)],
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
        )
    except FileNotFoundError:
        return {"status": "error", "issue": None, "detail": f"interpreter not found: {command[0]}"}
    except subprocess.TimeoutExpired:
        return {"status": "error", "issue": None, "detail": f"canonical validator timed out after {timeout_seconds:g}s"}

    stdout = completed.stdout.strip()
    stderr = completed.stderr.strip()[:4000]
    if completed.returncode not in (0, 1):
        return {
            "status": "error",
            "issue": None,
            "detail": stderr or f"canonical validator exited with code {completed.returncode}",
        }
    try:
        parsed = json.loads(stdout)
    except json.JSONDecodeError:
        return {"status": "error", "issue": None, "detail": "canonical validator did not print its versioned JSON result"}

    if (
        not isinstance(parsed, dict)
        or parsed.get("format") != CANONICAL_VALIDATION_FORMAT
        or parsed.get("version") != CANONICAL_VALIDATION_VERSION
    ):
        return {"status": "error", "issue": None, "detail": "canonical validator result has an unknown format or version"}
    result = parsed.get("result")
    if completed.returncode == 0 and parsed.get("ok") is True and isinstance(result, dict) and result.get("ok") is True:
        return {"status": "passed", "issue": None, "detail": None}
    issue = result.get("issue") if isinstance(result, dict) else None
    return {
        "status": "failed",
        "issue": issue if isinstance(issue, dict) else None,
        "detail": stderr or None,
    }


def assemble_run(options: AssembleOptions) -> AssembleResult:
    """Assemble a v3 or v4 .zpet package from an authoring config.

    Raises ZpetAssembleError for every failure (author input, IO, or canonical
    rejection); the report file is still written whenever the output path is
    known so tooling can read the structured reason.
    """
    config_path = options.config_path.expanduser().resolve()
    output = options.output.expanduser().resolve()
    report_path = (options.report_path.expanduser().resolve() if options.report_path else output.with_name(output.stem + ".report.json"))
    validator = resolve_canonical_validator(options)

    def fail(code: str, message: str) -> ZpetAssembleError:
        report = {
            "format": ASSEMBLE_REPORT_FORMAT,
            "version": ASSEMBLE_REPORT_VERSION,
            "ok": False,
            "output": str(output),
            "error": {"code": code, "message": message},
            "canonicalValidation": None,
            "tool": {"name": "zpet-assemble", "version": TOOL_VERSION},
        }
        try:
            _write_report(report_path, report)
        except OSError:
            pass
        return ZpetAssembleError(code, message)

    if not config_path.is_file():
        raise fail("config-not-found", f"authoring config does not exist: {config_path}")
    try:
        config = json.loads(config_path.read_text(encoding="utf-8"), object_pairs_hook=_unique_keys)
    except ValueError as exc:
        raise fail("invalid-config", f"authoring config is not valid JSON: {exc}") from exc
    if not isinstance(config, dict):
        raise fail("invalid-config", "authoring config must be a JSON object")
    if config.get("format") != AUTHORING_CONFIG_FORMAT or config.get("version") != AUTHORING_CONFIG_VERSION:
        raise fail(
            "invalid-config",
            f"authoring config must declare format '{AUTHORING_CONFIG_FORMAT}' version {AUTHORING_CONFIG_VERSION}",
        )
    if output.exists() and not options.overwrite:
        raise fail("output-exists", f"output already exists: {output} (pass --overwrite to replace it)")
    if output.suffix.lower() != ".zpet":
        raise fail("invalid-output", "assemble output must use the .zpet extension")

    try:
        idle_motion_style = validate_idle_motion_style(config.get("idleMotionStyle", _MISSING))
    except ValueError as exc:
        raise fail("invalid-config", str(exc)) from exc

    config_dir = config_path.parent
    metadata = config.get("metadata")
    if not isinstance(metadata, dict):
        raise fail("invalid-config", "metadata section is required")
    try:
        name = zpet_v1.sanitize_metadata_text(metadata.get("name"), zpet_v1.METADATA_TEXT_MAX_LENGTH, required=True)
    except zpet_v1.ZpetError as exc:
        raise fail("invalid-config", f"metadata.name is invalid: {exc}") from exc
    if not name:
        raise fail("invalid-config", "metadata.name must be a safe non-empty name")
    package_id = metadata.get("id")
    if package_id is not None:
        try:
            package_id = zpet_v1.sanitize_metadata_text(package_id, zpet_v1.METADATA_TEXT_MAX_LENGTH, required=False)
        except zpet_v1.ZpetError as exc:
            raise fail("invalid-config", f"metadata.id is invalid: {exc}") from exc
        if not package_id or not zpet_v1.PACKAGE_METADATA_ID_RE.fullmatch(package_id):
            raise fail("invalid-config", "metadata.id must match [A-Za-z0-9._~-]+")
    else:
        package_id = _derive_package_id(name)
    raw_version = metadata.get("version")
    if not isinstance(raw_version, str) or not raw_version.strip():
        raise fail("missing-version", "metadata.version is required and must be a safe non-empty string")
    try:
        version = zpet_v1.sanitize_metadata_text(raw_version, zpet_v1.METADATA_VERSION_MAX_LENGTH, required=True)
        author = zpet_v1.sanitize_metadata_text(metadata.get("author"), zpet_v1.METADATA_TEXT_MAX_LENGTH, required=False)
        description = zpet_v1.sanitize_metadata_text(metadata.get("description"), zpet_v1.METADATA_DESCRIPTION_MAX_LENGTH, required=False)
    except zpet_v1.ZpetError as exc:
        raise fail("invalid-metadata", f"metadata field is invalid: {exc}") from exc
    author = author or ""
    description = description or ""
    _check_version_in_filename(output, version)

    suite_section = config.get("suite")
    if suite_section is not None and not isinstance(suite_section, dict):
        raise fail("invalid-config", "suite section must be an object")
    suite_section = suite_section or {}
    scheduler_config = _validate_scheduler_config(suite_section.get("schedulerConfig"))

    explicit_groups = config.get("actionGroups")
    explicit_mode = "actionGroups" in config
    if "clips" in suite_section or ("clips" in config and not explicit_mode):
        raise fail("invalid-clips", "Declare clips at the root and bind them through explicit actionGroups")
    if not explicit_mode and "actionRoutes" in config:
        raise fail("invalid-config", "actionRoutes requires explicit actionGroups")
    images = config.get("images", {} if explicit_mode else None)
    if not isinstance(images, dict) or (not images and not explicit_mode):
        raise fail("invalid-config", "images section is required and must map slots to image paths")
    if not explicit_mode:
        unknown_slots = sorted(str(slot) for slot in images if str(slot) not in zpet_v1.SUPPORTED_VISUAL_SLOTS)
        if unknown_slots:
            raise fail("unsupported-slot", f"unsupported visual slots: {', '.join(unknown_slots)}")
        if "idle" not in images:
            raise fail("missing-idle", "images must provide the 'idle' slot so the imported pet can render")
    elif config.get("actionRoutes") is not None and not isinstance(config.get("actionRoutes"), list):
        raise fail("invalid-config", "actionRoutes must be an array")

    extra_assets = config.get("assets", {})
    if not isinstance(extra_assets, dict):
        raise fail("invalid-config", "assets must map stable asset ids to image paths")
    if "assets" in config and not explicit_mode:
        raise fail("invalid-config", "assets is only supported together with explicit actionGroups")

    interaction_raw = config.get("interaction")
    interaction_profile: dict[str, Any] | None = None
    if interaction_raw is not None:
        try:
            interaction_profile = validate_interaction_profile(interaction_raw)
        except ValueError as exc:
            raise fail("invalid-interaction-profile", str(exc)) from exc

    persona = _validate_persona(config.get("persona"))
    knowledge = _validate_knowledge(config.get("knowledge"))

    avatar_section = config.get("avatar")
    avatar_extra: dict[str, Any] | None = None
    if avatar_section is not None:
        if not isinstance(avatar_section, dict):
            raise fail("invalid-config", "avatar section must be an object")
        has_crop = avatar_section.get("crop") is not None
        if not has_crop and avatar_section.get("sourceImage") is not None:
            raise fail("invalid-config", "avatar.sourceImage is only meaningful together with avatar.crop")
        avatar_extra = {
            "crop": _validate_avatar_crop(avatar_section["crop"]) if has_crop else None,
            "has_source": avatar_section.get("sourceImage") is not None,
        }

    slot_asset_ids: dict[str, str] = {}
    asset_records: dict[str, dict[str, Any]] = {}
    gallery_names: dict[str, str] = {}
    original_names: dict[str, str] = {}
    image_bytes = 0
    for asset_id, value in [*images.items(), *extra_assets.items()]:
        asset_id = str(asset_id)
        if not zpet_v1.is_safe_asset_id(asset_id):
            raise fail("invalid-asset-id", f"image key cannot be used as a package asset id: {asset_id}")
        path, data, mime = _load_image_slot(config_dir, value, label=f"images.{asset_id}")
        image_bytes += len(data)
        if image_bytes > zpet_v1.TOTAL_ASSET_MAX_BYTES:
            raise fail("assets-too-large", "Portraits exceed the total asset budget")
        if asset_id in asset_records:
            raise fail("duplicate-asset", f"asset '{asset_id}' is declared more than once")
        archive_path = f"assets/{asset_id}{path.suffix.lower()}"
        if not explicit_mode:
            slot_asset_ids[asset_id] = asset_id
        asset_records[asset_id] = {"path": archive_path, "mime": mime, "size": len(data), "bytes": data}
        gallery_names[asset_id] = path.stem or asset_id
        original_names[asset_id] = path.name

    planned_groups = None
    planned_routes = None
    if explicit_mode:
        try:
            planned_groups, planned_routes, appearance_assets = _normalize_authoring_action_groups(
                explicit_groups,
                asset_records,
                routes_value=config.get("actionRoutes"),
                interaction_profile=interaction_profile,
            )
        except ValueError as exc:
            raise fail("invalid-action-groups", str(exc)) from exc
        slot_asset_ids = appearance_assets
        for slot_id, asset_id in slot_asset_ids.items():
            gallery_names[slot_id] = gallery_names.get(asset_id, slot_id)
            original_names[slot_id] = original_names.get(asset_id, slot_id)

    avatar_image = None
    avatar_source_image = None
    if avatar_section is not None:
        avatar_value = avatar_section.get("image")
        if avatar_value is None:
            raise fail("invalid-config", "avatar.image is required when the avatar section is present")
        path, data, mime = _load_image_slot(config_dir, avatar_value, label="avatar.image")
        asset_id = "avatar"
        if asset_id in asset_records or (avatar_extra and avatar_extra["has_source"] and "avatar-source" in asset_records):
            raise fail("duplicate-asset", "An avatar would overwrite an existing portrait")
        archive_path = f"assets/{asset_id}{path.suffix.lower()}"
        asset_records[asset_id] = {"path": archive_path, "mime": mime, "size": len(data), "bytes": data}
        avatar_image = {"assetId": asset_id, "name": path.name}
        if avatar_extra and avatar_extra["has_source"]:
            source_value = avatar_section.get("sourceImage")
            source_path, source_data, source_mime = _load_image_slot(config_dir, source_value, label="avatar.sourceImage")
            source_asset_id = "avatar-source"
            asset_records[source_asset_id] = {
                "path": f"assets/{source_asset_id}{source_path.suffix.lower()}",
                "mime": source_mime,
                "size": len(source_data),
                "bytes": source_data,
            }
            avatar_source_image = {"assetId": source_asset_id, "name": source_path.name}

    suite_name = suite_section.get("name")
    if suite_name is not None and (not isinstance(suite_name, str) or not suite_name.strip()):
        raise fail("invalid-config", "suite.name must be a non-empty string when provided")
    suite_name = suite_name.strip() if isinstance(suite_name, str) else name

    suite = build_v2_suite(
        suite_name=suite_name,
        slot_asset_ids=slot_asset_ids,
        gallery_names=gallery_names,
        original_names=original_names,
        interaction_profile=interaction_profile,
        planned_groups=planned_groups,
        planned_routes=planned_routes,
        idle_motion_style=idle_motion_style,
    )
    suite["schedulerConfig"] = scheduler_config
    if interaction_profile is not None:
        # Provenance vocabulary is hatch-owned; an author-config package only
        # claims it when an explicit bounded profile was applied.
        suite["interactionProfile"] = interaction_profile_summary(interaction_profile, origin="hatch-profile")
    if persona is not None:
        suite["aiPersona"] = persona
    if knowledge is not None:
        suite["knowledgeSkill"] = knowledge
    if avatar_image is not None:
        avatar: dict[str, Any] = {
            "schemaVersion": 1,
            "assetRef": {"type": "package", "assetId": avatar_image["assetId"]},
        }
        if avatar_extra and avatar_extra["crop"] is not None:
            source_ref = (
                {"type": "package", "assetId": avatar_source_image["assetId"]}
                if avatar_source_image
                else {"type": "package", "assetId": avatar_image["assetId"]}
            )
            avatar["source"] = {"assetRef": source_ref, "crop": avatar_extra["crop"]}
        suite["avatar"] = avatar

    try:
        clip_budget = _assemble_clips(config.get("clips", _MISSING), config_dir, suite, asset_records)
    except (OSError, ValueError) as exc:
        raise fail("invalid-clips", str(exc)) from exc
    manifest = {
        "format": PACKAGE_FORMAT,
        "version": CLIP_PACKAGE_VERSION if clip_budget else PACKAGE_VERSION,
        "metadata": {
            "id": package_id,
            "name": name,
            "author": author,
            "version": version,
            "description": description,
        },
        "suite": suite,
        "assets": {asset_id: {key: record[key] for key in ("path", "mime", "size")} for asset_id, record in asset_records.items()},
    }

    if len(asset_records) > zpet_v1.ASSET_MAX_COUNT:
        raise fail("too-many-assets", f"package declares too many assets. Limit: {zpet_v1.ASSET_MAX_COUNT}")
    total_bytes = sum(record["size"] for record in asset_records.values())
    if total_bytes > zpet_v1.TOTAL_ASSET_MAX_BYTES:
        raise fail("assets-too-large", "package assets exceed the total size budget")

    # Keep the .zpet suffix on the temp file so the canonical adapter (and any
    # other extension-based routing) still sees an archive path.
    temp_output = output.with_name(f"{output.stem}.tmp-{os.getpid()}{output.suffix}")
    try:
        write_v2_archive(
            temp_output,
            manifest,
            {record["path"]: record["bytes"] for record in asset_records.values()},
        )
    except OSError as exc:
        temp_output.unlink(missing_ok=True)
        raise fail("write-failed", f"could not write package: {exc}") from exc

    package_bytes = temp_output.read_bytes()
    sha256 = hashlib.sha256(package_bytes).hexdigest()

    canonical: dict[str, Any] | None = None
    if validator is not None:
        command, validator_path = validator
        canonical = run_canonical_validator(command, temp_output)
        if canonical["status"] != "passed":
            temp_output.unlink(missing_ok=True)
            detail = canonical.get("detail") or ""
            issue = canonical.get("issue") or {}
            message = f"canonical validation {canonical['status']}"
            if issue.get("code"):
                message = f"canonical validation rejected the package: {issue.get('code')}"
                if issue.get("path"):
                    message += f" at {issue['path']}"
            report = {
                "packageVersion": manifest["version"],
                **({"clipBudget": clip_budget} if clip_budget else {}),
                "format": ASSEMBLE_REPORT_FORMAT,
                "version": ASSEMBLE_REPORT_VERSION,
                "ok": False,
                "output": str(output),
                "bytes": len(package_bytes),
                "sha256": sha256,
                "metadata": {"id": package_id, "name": name, "version": version},
                "assetCount": len(asset_records),
                "slotAssets": slot_asset_ids,
                "actionGroupCount": len(suite["actionGroups"]["groups"]),
                "routeCount": len(suite["actionRoutes"]["routes"]),
                "galleryCount": len(suite["galleryItems"]),
                "canonicalValidation": {**canonical, "validator": str(validator_path)},
                "tool": {"name": "zpet-assemble", "version": TOOL_VERSION},
            }
            try:
                _write_report(report_path, report)
            except OSError:
                pass
            raise ZpetAssembleError(
                "canonical-validation-failed",
                f"{message} ({detail})" if detail else message,
            )

    os.replace(temp_output, output)

    report = {
        "packageVersion": manifest["version"],
        **({"clipBudget": clip_budget} if clip_budget else {}),
        "format": ASSEMBLE_REPORT_FORMAT,
        "version": ASSEMBLE_REPORT_VERSION,
        "ok": True,
        "output": str(output),
        "bytes": len(package_bytes),
        "sha256": sha256,
        "metadata": {"id": package_id, "name": name, "version": version},
        "assetCount": len(asset_records),
        "slotAssets": slot_asset_ids,
        "actionGroupCount": len(suite["actionGroups"]["groups"]),
        "routeCount": len(suite["actionRoutes"]["routes"]),
        "galleryCount": len(suite["galleryItems"]),
        "canonicalValidation": canonical if canonical is not None else {"status": "skipped", "issue": None, "detail": None},
        "tool": {"name": "zpet-assemble", "version": TOOL_VERSION},
    }
    _write_report(report_path, report)
    return AssembleResult(report=report, output=output)
