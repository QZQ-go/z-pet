from __future__ import annotations

import json
import re
import shutil
import zipfile
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Any

ZPET_PACKAGE_FORMAT = "zpet"
LEGACY_PACKAGE_FORMAT = "z-pet-suite"
ZPET_PACKAGE_VERSION = 1
MANIFEST_PATH = "manifest.json"
ASSET_PATH_PREFIX = "assets/"
PREVIEW_PATH = "thumbnails/preview.webp"

MANIFEST_MAX_BYTES = 2 * 1024 * 1024
ASSET_MAX_BYTES = 8 * 1024 * 1024
TOTAL_ASSET_MAX_BYTES = 512 * 1024 * 1024
ARCHIVE_MAX_BYTES = 520 * 1024 * 1024
ASSET_MAX_COUNT = 2048
IMAGE_MAX_DIMENSION = 4096
PATH_MAX_LENGTH = 160
ASSET_ID_MAX_LENGTH = 80
METADATA_TEXT_MAX_LENGTH = 80
METADATA_VERSION_MAX_LENGTH = 40
METADATA_DESCRIPTION_MAX_LENGTH = 1000

SUPPORTED_VISUAL_SLOTS = [
    "idle",
    "free-activity",
    "working",
    "rest-phone",
    "rest-tiptoe",
    "rest-popsicle",
    "rest-looking",
    "feedback-head-pat",
    "feedback-shy",
    "feedback-phone-call",
    "feedback-thinking",
    "expression",
    "expression-singing",
    "expression-crying",
    "expression-angry",
    "expression-happy",
    "expression-sleepy",
    "expression-smug",
    "expression-confused",
]

SYSTEM_ASSET_IDS = {
    "default-pet/idle",
    "default-pet/working",
    "default-pet/rest-phone",
    "default-pet/rest-tiptoe",
    "default-pet/rest-popsicle",
    "default-pet/rest-looking",
    "default-pet/feedback-head-pat",
    "default-pet/feedback-shy",
    "default-pet/feedback-phone-call",
    "default-pet/feedback-thinking",
    "default-pet/expression",
    "default-pet/expression-singing",
    "default-pet/expression-crying",
    "default-pet/expression-angry",
    "default-pet/expression-happy",
    "default-pet/expression-sleepy",
    "default-pet/expression-smug",
    "default-pet/expression-confused",
}

PACKAGE_ASSET_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._~-]*$")
PACKAGE_ASSET_PATH_RE = re.compile(r"^assets/[A-Za-z0-9][A-Za-z0-9._~/-]*\.(?:png|webp)$", re.IGNORECASE)
PACKAGE_METADATA_ID_RE = re.compile(r"^[A-Za-z0-9._~-]+$")
URL_PROTOCOL_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")
ABSOLUTE_PATH_RE = re.compile(r"^(?:/|[A-Za-z]:[\\/])")
SENSITIVE_TEXT_RE = re.compile(r"(?:api[_-]?key|access[_-]?token|bearer\s+|password\s*=|secret[_-]?key)", re.IGNORECASE)


class ZpetError(ValueError):
    pass


@dataclass(frozen=True)
class PackageBundle:
    manifest: dict[str, Any]
    entries: dict[str, bytes]
    normalized_from_wrapper: bool = False
    source_kind: str = "directory"


def load_package_bundle(source: Path) -> PackageBundle:
    source = source.expanduser().resolve()
    if source.is_dir():
        entries = read_directory_entries(source)
        return validate_open_entries(entries, source_kind="directory")

    if source.is_file():
        if source.stat().st_size > ARCHIVE_MAX_BYTES:
            raise ZpetError("Package archive is too large.")
        entries = read_archive_entries(source.read_bytes())
        return validate_open_entries(entries, source_kind=_source_kind_for_path(source))

    raise ZpetError(f"Package source does not exist: {source}")


def read_directory_entries(root: Path) -> dict[str, bytes]:
    entries: dict[str, bytes] = {}
    total_bytes = 0
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if path.is_symlink():
            raise ZpetError(f"Directory package contains a symlink: {path}")
        relative_path = path.relative_to(root).as_posix()
        if not is_safe_entry_path(relative_path):
            raise ZpetError(f"Unsafe package path: {relative_path}")
        if path.stat().st_size + total_bytes > ARCHIVE_MAX_BYTES:
            raise ZpetError("Package directory is too large.")
        data = path.read_bytes()
        total_bytes += len(data)
        entries[relative_path] = data

    if total_bytes > ARCHIVE_MAX_BYTES:
        raise ZpetError("Package directory is too large.")
    return entries


def read_archive_entries(archive_bytes: bytes) -> dict[str, bytes]:
    if not archive_bytes or len(archive_bytes) > ARCHIVE_MAX_BYTES:
        raise ZpetError("Archive is empty or too large.")

    try:
        with zipfile.ZipFile(BytesIO(archive_bytes)) as archive:
            entries: dict[str, bytes] = {}
            total_bytes = 0
            for info in archive.infolist():
                path = info.filename
                if path.endswith("/"):
                    continue
                if info.file_size > ARCHIVE_MAX_BYTES:
                    raise ZpetError(f"Archive entry is too large: {path}")
                if not is_safe_entry_path(path):
                    raise ZpetError(f"Unsafe archive entry: {path}")
                data = archive.read(info)
                total_bytes += len(data)
                if total_bytes > ARCHIVE_MAX_BYTES:
                    raise ZpetError("Archive is too large after extraction.")
                entries[path] = data
    except zipfile.BadZipFile as exc:
        raise ZpetError(f"Archive could not be read as zip: {exc}") from exc

    return entries


def validate_open_entries(entries: dict[str, bytes], *, source_kind: str = "directory") -> PackageBundle:
    normalized_entries, normalized_from_wrapper = normalize_entries(entries)
    assert_allowed_entries(normalized_entries)
    manifest = read_manifest(normalized_entries)
    validate_manifest(manifest)
    validate_payloads(normalized_entries, manifest)
    return PackageBundle(
        manifest=manifest,
        entries=normalized_entries,
        normalized_from_wrapper=normalized_from_wrapper,
        source_kind=source_kind,
    )


def normalize_entries(entries: dict[str, bytes]) -> tuple[dict[str, bytes], bool]:
    if MANIFEST_PATH in entries:
        return entries, False

    top_level_names = {path.split("/", 1)[0] for path in entries if path.split("/", 1)[0]}
    if len(top_level_names) != 1:
        raise ZpetError("Package must contain manifest.json at the root or inside one top-level wrapper directory.")

    wrapper = next(iter(top_level_names))
    if not is_safe_entry_path(wrapper):
        raise ZpetError(f"Unsafe wrapper directory: {wrapper}")

    prefix = f"{wrapper}/"
    normalized: dict[str, bytes] = {}
    for path, data in entries.items():
        if not path.startswith(prefix):
            raise ZpetError(f"Archive entry is outside wrapper directory: {path}")
        normalized_path = path[len(prefix):]
        if not is_safe_entry_path(normalized_path):
            raise ZpetError(f"Unsafe archive entry after wrapper normalization: {path}")
        normalized[normalized_path] = data

    if MANIFEST_PATH not in normalized:
        raise ZpetError("Package is missing manifest.json.")
    return normalized, True


def assert_allowed_entries(entries: dict[str, bytes]) -> None:
    total_bytes = sum(len(data) for data in entries.values())
    if total_bytes > ARCHIVE_MAX_BYTES:
        raise ZpetError("Package entries are too large.")

    for path in entries:
        if path == MANIFEST_PATH or path == PREVIEW_PATH:
            continue
        if not is_safe_asset_path(path):
            raise ZpetError(f"Unexpected package entry: {path}")


def read_manifest(entries: dict[str, bytes]) -> dict[str, Any]:
    data = entries.get(MANIFEST_PATH)
    if not data:
        raise ZpetError("Package is missing manifest.json.")
    if len(data) > MANIFEST_MAX_BYTES:
        raise ZpetError("manifest.json is too large.")
    try:
        manifest = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ZpetError(f"manifest.json is not valid JSON: {exc}") from exc
    if not isinstance(manifest, dict):
        raise ZpetError("manifest.json must contain a JSON object.")
    return manifest


def validate_manifest(manifest: dict[str, Any]) -> None:
    if manifest.get("format") != ZPET_PACKAGE_FORMAT or manifest.get("version") != ZPET_PACKAGE_VERSION:
        raise ZpetError(f"Unsupported package format: {manifest.get('format')} v{manifest.get('version')}.")
    metadata = manifest.get("metadata")
    assets = manifest.get("assets")
    suite = manifest.get("suite")
    if not isinstance(metadata, dict):
        raise ZpetError("manifest.json is missing metadata.")
    validate_metadata(metadata)
    if not isinstance(assets, dict):
        raise ZpetError("manifest.json is missing assets.")
    validate_assets_metadata(assets)
    if not isinstance(suite, dict):
        raise ZpetError("manifest.json is missing suite.")
    validate_suite(suite, assets)


def validate_metadata(metadata: dict[str, Any]) -> None:
    metadata_id = sanitize_metadata_text(metadata.get("id"), METADATA_TEXT_MAX_LENGTH, required=True)
    metadata_name = sanitize_metadata_text(metadata.get("name"), METADATA_TEXT_MAX_LENGTH, required=True)
    if not metadata_id or not PACKAGE_METADATA_ID_RE.fullmatch(metadata_id):
        raise ZpetError("metadata.id must be a safe non-empty id.")
    if not metadata_name:
        raise ZpetError("metadata.name must be a safe non-empty name.")
    sanitize_metadata_text(metadata.get("author"), METADATA_TEXT_MAX_LENGTH, required=False)
    sanitize_metadata_text(metadata.get("version"), METADATA_VERSION_MAX_LENGTH, required=False)
    sanitize_metadata_text(metadata.get("description"), METADATA_DESCRIPTION_MAX_LENGTH, required=False)


def validate_assets_metadata(assets: dict[str, Any]) -> None:
    if len(assets) > ASSET_MAX_COUNT:
        raise ZpetError(f"Package declares too many assets. Limit: {ASSET_MAX_COUNT}.")
    for raw_asset_id, raw_asset in assets.items():
        asset_id = raw_asset_id.strip() if isinstance(raw_asset_id, str) else ""
        if not is_safe_asset_id(asset_id):
            raise ZpetError(f"Invalid asset id: {raw_asset_id}")
        if not isinstance(raw_asset, dict):
            raise ZpetError(f"Invalid asset metadata: {asset_id}")
        path = raw_asset.get("path")
        mime = raw_asset.get("mime")
        size = raw_asset.get("size")
        if not isinstance(path, str) or not is_safe_asset_path(path.strip()):
            raise ZpetError(f"Invalid asset path for {asset_id}: {path}")
        if mime not in {"image/png", "image/webp"}:
            raise ZpetError(f"Unsupported asset MIME for {asset_id}: {mime}")
        if not is_matching_asset_mime(path.strip(), mime):
            raise ZpetError(f"Asset path and MIME do not match for {asset_id}.")
        if not isinstance(size, (int, float)) or not (round(size) == size) or int(size) <= 0:
            raise ZpetError(f"Invalid asset size for {asset_id}.")


def validate_suite(suite: dict[str, Any], assets: dict[str, Any]) -> None:
    if "name" in suite and not isinstance(suite["name"], str):
        raise ZpetError("suite.name must be a string.")
    validate_ref_map(suite.get("appearanceRefs"), assets, "appearanceRefs")
    validate_action_groups(suite.get("actionGroups"), assets, "actionGroups")
    validate_action_groups(suite.get("createdActionGroups"), assets, "createdActionGroups")
    validate_gallery_items(suite.get("galleryItems"), assets)
    validate_ref_collection_matches_assets(suite, assets)


def validate_ref_map(value: Any, assets: dict[str, Any], label: str) -> None:
    if value is None:
        return
    if not isinstance(value, dict):
        raise ZpetError(f"suite.{label} must be an object.")
    for slot, ref in value.items():
        if slot not in SUPPORTED_VISUAL_SLOTS:
            continue
        validate_asset_ref(ref, assets, f"suite.{label}.{slot}")


def validate_action_groups(value: Any, assets: dict[str, Any], label: str) -> None:
    if value is None:
        return
    if not isinstance(value, list):
        raise ZpetError(f"suite.{label} must be an array.")
    for index, group in enumerate(value):
        if not isinstance(group, dict):
            raise ZpetError(f"suite.{label}[{index}] must be an object.")
        if "assetRef" in group:
            validate_asset_ref(group["assetRef"], assets, f"suite.{label}[{index}].assetRef")


def validate_gallery_items(value: Any, assets: dict[str, Any]) -> None:
    if value is None:
        return
    if not isinstance(value, list):
        raise ZpetError("suite.galleryItems must be an array.")
    for index, item in enumerate(value):
        if not isinstance(item, dict):
            raise ZpetError(f"suite.galleryItems[{index}] must be an object.")
        if "assetRef" in item:
            validate_asset_ref(item["assetRef"], assets, f"suite.galleryItems[{index}].assetRef")


def validate_asset_ref(ref: Any, assets: dict[str, Any], label: str) -> None:
    if not isinstance(ref, dict):
        raise ZpetError(f"{label} must be an asset ref object.")
    ref_type = ref.get("type")
    asset_id = ref.get("assetId")
    if not isinstance(asset_id, str):
        raise ZpetError(f"{label}.assetId must be a string.")
    asset_id = asset_id.strip()
    if ref_type == "package":
        if not is_safe_asset_id(asset_id) or asset_id not in assets:
            raise ZpetError(f"{label} references a missing package asset: {asset_id}")
        return
    if ref_type == "system":
        if asset_id not in SYSTEM_ASSET_IDS:
            raise ZpetError(f"{label} references an unknown system asset: {asset_id}")
        return
    if ref_type == "user":
        raise ZpetError(f"{label} uses a portable user ref; use package refs in v1 packages.")
    raise ZpetError(f"{label} has unsupported ref type: {ref_type}")


def validate_ref_collection_matches_assets(suite: dict[str, Any], assets: dict[str, Any]) -> None:
    referenced = collect_package_asset_refs(suite)
    asset_ids = set(assets.keys())
    if referenced != asset_ids:
        missing = sorted(referenced - asset_ids)
        unused = sorted(asset_ids - referenced)
        parts = []
        if missing:
            parts.append(f"missing assets: {', '.join(missing)}")
        if unused:
            parts.append(f"unreferenced assets: {', '.join(unused)}")
        raise ZpetError(f"Manifest assets must exactly match package refs ({'; '.join(parts)}).")


def collect_package_asset_refs(suite: dict[str, Any]) -> set[str]:
    refs: set[str] = set()
    appearance_refs = suite.get("appearanceRefs")
    if isinstance(appearance_refs, dict):
        for ref in appearance_refs.values():
            if isinstance(ref, dict) and ref.get("type") == "package" and isinstance(ref.get("assetId"), str):
                refs.add(ref["assetId"].strip())

    gallery_items = suite.get("galleryItems")
    if isinstance(gallery_items, list):
        for item in gallery_items:
            ref = item.get("assetRef") if isinstance(item, dict) else None
            if isinstance(ref, dict) and ref.get("type") == "package" and isinstance(ref.get("assetId"), str):
                refs.add(ref["assetId"].strip())

    for key in ("actionGroups", "createdActionGroups"):
        groups = suite.get(key)
        if not isinstance(groups, list):
            continue
        for group in groups:
            ref = group.get("assetRef") if isinstance(group, dict) else None
            if isinstance(ref, dict) and ref.get("type") == "package" and isinstance(ref.get("assetId"), str):
                refs.add(ref["assetId"].strip())
    return refs


def validate_payloads(entries: dict[str, bytes], manifest: dict[str, Any]) -> None:
    assets = manifest["assets"]
    manifest_asset_paths = {asset["path"].strip() for asset in assets.values()}
    source_asset_paths = {path for path in entries if path.startswith(ASSET_PATH_PREFIX)}
    if source_asset_paths != manifest_asset_paths:
        missing = sorted(manifest_asset_paths - source_asset_paths)
        extra = sorted(source_asset_paths - manifest_asset_paths)
        parts = []
        if missing:
            parts.append(f"missing files: {', '.join(missing)}")
        if extra:
            parts.append(f"extra files: {', '.join(extra)}")
        raise ZpetError(f"Asset files must match manifest assets ({'; '.join(parts)}).")

    total_asset_bytes = 0
    for asset_id, asset in assets.items():
        path = asset["path"].strip()
        mime = asset["mime"]
        expected_size = int(round(asset["size"]))
        data = entries.get(path)
        if data is None:
            raise ZpetError(f"Missing asset payload for {asset_id}: {path}")
        if len(data) != expected_size:
            raise ZpetError(f"Asset size mismatch for {asset_id}: manifest={expected_size}, actual={len(data)}.")
        if len(data) > ASSET_MAX_BYTES:
            raise ZpetError(f"Asset is too large: {asset_id}")
        dimensions = read_image_dimensions(data, mime)
        if dimensions is None:
            raise ZpetError(f"Asset image header is invalid: {asset_id}")
        width, height = dimensions
        if width <= 0 or height <= 0 or width > IMAGE_MAX_DIMENSION or height > IMAGE_MAX_DIMENSION:
            raise ZpetError(f"Asset dimensions exceed limits: {asset_id}")
        total_asset_bytes += len(data)

    if total_asset_bytes > TOTAL_ASSET_MAX_BYTES:
        raise ZpetError("Package assets are too large in total.")

    if PREVIEW_PATH in entries:
        preview = entries[PREVIEW_PATH]
        if not preview:
            raise ZpetError("Preview image is empty.")
        if read_image_dimensions(preview, "image/webp") is None:
            raise ZpetError("Preview image must be a valid WebP payload.")


def package_directory(source_dir: Path, output: Path, *, overwrite: bool = False) -> PackageBundle:
    bundle = load_package_bundle(source_dir)
    if bundle.source_kind != "directory":
        raise ZpetError("zpet package expects an authoring directory as input.")
    if output.exists() and not overwrite:
        raise FileExistsError(f"Output already exists: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    write_archive(bundle.entries, output)
    return bundle


def write_archive(entries: dict[str, bytes], output: Path) -> None:
    with zipfile.ZipFile(output, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(entries):
            info = zipfile.ZipInfo(path)
            info.date_time = (1980, 1, 1, 0, 0, 0)
            info.compress_type = zipfile.ZIP_DEFLATED if path == MANIFEST_PATH else zipfile.ZIP_STORED
            archive.writestr(info, entries[path])


def preview_summary(bundle: PackageBundle) -> dict[str, Any]:
    manifest = bundle.manifest
    suite = manifest.get("suite", {})
    metadata = manifest.get("metadata", {})
    gallery_items = suite.get("galleryItems")
    return {
        "format": manifest.get("format"),
        "version": manifest.get("version"),
        "packageName": metadata.get("name", ""),
        "packageId": metadata.get("id", ""),
        "author": metadata.get("author", ""),
        "packageVersion": metadata.get("version", ""),
        "description": metadata.get("description", ""),
        "suiteName": suite.get("name", metadata.get("name", "")),
        "assetCount": len(manifest.get("assets", {})),
        "galleryItemCount": len(gallery_items) if isinstance(gallery_items, list) else 0,
        "hasPreview": PREVIEW_PATH in bundle.entries,
        "sourceKind": bundle.source_kind,
        "normalizedFromWrapper": bundle.normalized_from_wrapper,
    }


def convert_legacy_package(source: Path, output: Path, *, output_format: str = "directory", overwrite: bool = False) -> PackageBundle:
    source = source.expanduser().resolve()
    if not source.is_file():
        raise ZpetError(f"Legacy package does not exist: {source}")
    entries = read_archive_entries(source.read_bytes())
    manifest = read_manifest(entries)
    if manifest.get("format") == ZPET_PACKAGE_FORMAT and manifest.get("version") == ZPET_PACKAGE_VERSION:
        bundle = validate_open_entries(entries, source_kind=_source_kind_for_path(source))
    elif manifest.get("format") == LEGACY_PACKAGE_FORMAT and manifest.get("version") == ZPET_PACKAGE_VERSION:
        converted_entries = convert_legacy_entries(entries, source)
        bundle = validate_open_entries(converted_entries, source_kind="directory")
    else:
        raise ZpetError(f"Unsupported legacy package format: {manifest.get('format')} v{manifest.get('version')}.")

    if output_format == "directory":
        write_directory(bundle.entries, output, overwrite=overwrite)
    elif output_format in {"zpet", "zip"}:
        if output.exists() and not overwrite:
            raise FileExistsError(f"Output already exists: {output}")
        output.parent.mkdir(parents=True, exist_ok=True)
        write_archive(bundle.entries, output)
    else:
        raise ZpetError("output_format must be directory, zpet, or zip.")
    return bundle


def convert_legacy_entries(entries: dict[str, bytes], source: Path) -> dict[str, bytes]:
    manifest = read_manifest(entries)
    if manifest.get("format") != LEGACY_PACKAGE_FORMAT or manifest.get("version") != ZPET_PACKAGE_VERSION:
        raise ZpetError("Input is not a legacy z-pet-suite v1 package.")
    legacy_assets = manifest.get("assets")
    suite = manifest.get("suite")
    if not isinstance(legacy_assets, dict) or not isinstance(suite, dict):
        raise ZpetError("Legacy package is missing suite or assets.")

    asset_records = read_legacy_asset_records(legacy_assets, entries)
    suite_name = sanitize_metadata_text(suite.get("name"), METADATA_TEXT_MAX_LENGTH, required=False) or source.stem or "Imported Pet"
    appearance_refs = convert_appearance_refs(suite.get("appearanceRefs"), asset_records)
    if "idle" not in appearance_refs and "idle" in asset_records:
        appearance_refs["idle"] = {"type": "package", "assetId": "idle"}

    gallery_items = convert_gallery_items(suite.get("galleryItems"), asset_records)
    ensure_gallery_items_for_assets(gallery_items, asset_records)
    action_groups = convert_action_groups(suite.get("actionGroups"), appearance_refs, asset_records)
    created_action_groups = convert_action_groups(suite.get("createdActionGroups"), appearance_refs, asset_records)

    used_asset_ids = collect_package_asset_refs({
        "appearanceRefs": appearance_refs,
        "galleryItems": gallery_items,
        "actionGroups": action_groups,
        "createdActionGroups": created_action_groups,
    })
    if not used_asset_ids:
        raise ZpetError("Converted package would not contain any referenced assets.")

    assets = {
        asset_id: {
            "path": record["path"],
            "mime": record["mime"],
            "size": record["size"],
        }
        for asset_id, record in asset_records.items()
        if asset_id in used_asset_ids
    }

    converted = {
        "format": ZPET_PACKAGE_FORMAT,
        "version": ZPET_PACKAGE_VERSION,
        "metadata": {
            "id": create_metadata_id(suite_name),
            "name": suite_name,
            "author": "",
            "version": "1.0.0",
            "description": "",
        },
        "suite": {
            "name": suite_name,
            "schedulerConfig": convert_scheduler_config(suite.get("restConfig")),
            "appearanceRefs": appearance_refs,
            "actionEditorActionGroupSettings": suite.get("actionEditorActionGroupSettings") if isinstance(suite.get("actionEditorActionGroupSettings"), dict) else {},
            "actionGroups": action_groups,
            "createdActionGroups": created_action_groups,
            "removedActionEditorActionGroupIds": suite.get("removedActionEditorActionGroupIds") if isinstance(suite.get("removedActionEditorActionGroupIds"), list) else [],
            "triggerBindings": suite.get("triggerBindings") if isinstance(suite.get("triggerBindings"), dict) else {},
            "galleryItems": gallery_items,
        },
        "assets": assets,
    }
    if isinstance(suite.get("aiPersona"), dict):
        converted["suite"]["aiPersona"] = suite["aiPersona"]

    converted_entries = {MANIFEST_PATH: json.dumps(converted, ensure_ascii=False, indent=2).encode("utf-8")}
    for asset_id, asset in assets.items():
        converted_entries[asset["path"]] = asset_records[asset_id]["bytes"]
    preview = entries.get(PREVIEW_PATH)
    if preview and read_image_dimensions(preview, "image/webp") is not None:
        converted_entries[PREVIEW_PATH] = preview
    return converted_entries


def read_legacy_asset_records(raw_assets: dict[str, Any], entries: dict[str, bytes]) -> dict[str, dict[str, Any]]:
    records: dict[str, dict[str, Any]] = {}
    total_bytes = 0
    for raw_asset_id, raw_asset in raw_assets.items():
        asset_id = raw_asset_id.strip() if isinstance(raw_asset_id, str) else ""
        if not is_safe_asset_id(asset_id):
            raise ZpetError(f"Invalid legacy asset id: {raw_asset_id}")
        if not isinstance(raw_asset, dict):
            raise ZpetError(f"Invalid legacy asset metadata: {asset_id}")
        path = raw_asset.get("path")
        mime = raw_asset.get("mime")
        size = raw_asset.get("size")
        if not isinstance(path, str) or not is_safe_asset_path(path.strip()):
            raise ZpetError(f"Invalid legacy asset path for {asset_id}: {path}")
        if mime not in {"image/png", "image/webp"} or not is_matching_asset_mime(path.strip(), mime):
            raise ZpetError(f"Invalid legacy asset MIME for {asset_id}.")
        if not isinstance(size, (int, float)) or int(round(size)) <= 0:
            raise ZpetError(f"Invalid legacy asset size for {asset_id}.")
        data = entries.get(path.strip())
        if data is None:
            raise ZpetError(f"Missing legacy asset payload for {asset_id}: {path}")
        if len(data) != int(round(size)):
            raise ZpetError(f"Legacy asset size mismatch for {asset_id}.")
        if len(data) > ASSET_MAX_BYTES or read_image_dimensions(data, mime) is None:
            raise ZpetError(f"Legacy asset image is invalid: {asset_id}")
        total_bytes += len(data)
        records[asset_id] = {"path": path.strip(), "mime": mime, "size": len(data), "bytes": data}

    if not records:
        raise ZpetError("Legacy manifest does not declare any assets.")
    if len(records) > ASSET_MAX_COUNT:
        raise ZpetError(f"Legacy manifest declares too many assets. Limit: {ASSET_MAX_COUNT}.")
    if total_bytes > TOTAL_ASSET_MAX_BYTES:
        raise ZpetError("Legacy assets are too large in total.")
    return records


def convert_appearance_refs(value: Any, asset_records: dict[str, dict[str, Any]]) -> dict[str, dict[str, str]]:
    if not isinstance(value, dict):
        return {}
    refs: dict[str, dict[str, str]] = {}
    for slot in SUPPORTED_VISUAL_SLOTS:
        ref = sanitize_package_ref(value.get(slot), asset_records)
        if ref:
            refs[slot] = ref
    return refs


def convert_gallery_items(value: Any, asset_records: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    items: list[dict[str, Any]] = []
    used_ids: set[str] = set()
    for index, item in enumerate(value):
        if not isinstance(item, dict):
            continue
        asset_ref = sanitize_package_ref(item.get("assetRef"), asset_records) or infer_package_ref_from_asset_id(item.get("assetId"), asset_records)
        if not asset_ref:
            continue
        asset_id = asset_ref["assetId"]
        item_id = unique_id(sanitize_metadata_text(item.get("id"), METADATA_TEXT_MAX_LENGTH, required=False) or f"gallery-{asset_id}-{index}", used_ids)
        items.append({
            "id": item_id,
            "name": sanitize_metadata_text(item.get("name"), METADATA_TEXT_MAX_LENGTH, required=False) or asset_id,
            "originalImageName": sanitize_metadata_text(item.get("originalImageName"), METADATA_TEXT_MAX_LENGTH, required=False) or Path(asset_records[asset_id]["path"]).name,
            "userImageName": sanitize_metadata_text(item.get("userImageName"), METADATA_TEXT_MAX_LENGTH, required=False) or "",
            "assetRef": asset_ref,
        })
    return items


def ensure_gallery_items_for_assets(items: list[dict[str, Any]], asset_records: dict[str, dict[str, Any]]) -> None:
    referenced = {item.get("assetRef", {}).get("assetId") for item in items}
    used_ids = {item["id"] for item in items}
    for asset_id, record in asset_records.items():
        if asset_id in referenced:
            continue
        items.append({
            "id": unique_id(f"gallery-{asset_id}", used_ids),
            "name": asset_id,
            "originalImageName": Path(record["path"]).name,
            "userImageName": "",
            "assetRef": {"type": "package", "assetId": asset_id},
        })


def convert_action_groups(value: Any, appearance_refs: dict[str, dict[str, str]], asset_records: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    groups: list[dict[str, Any]] = []
    for group in value:
        if not isinstance(group, dict):
            continue
        portable = {
            key: val
            for key, val in group.items()
            if key not in {"imageSrc", "src", "assetId", "suiteId", "assetRef"}
        }
        explicit_ref = sanitize_package_ref(group.get("assetRef"), asset_records)
        visual_slot = portable.get("visualSlot")
        fallback_ref = appearance_refs.get(visual_slot) if isinstance(visual_slot, str) else None
        asset_ref = explicit_ref or fallback_ref
        if asset_ref:
            portable["assetRef"] = asset_ref
        groups.append(portable)
    return groups


def sanitize_package_ref(value: Any, asset_records: dict[str, dict[str, Any]]) -> dict[str, str] | None:
    if not isinstance(value, dict) or value.get("type") != "package":
        return None
    asset_id = value.get("assetId")
    if not isinstance(asset_id, str):
        return None
    asset_id = asset_id.strip()
    if not is_safe_asset_id(asset_id) or asset_id not in asset_records:
        return None
    return {"type": "package", "assetId": asset_id}


def infer_package_ref_from_asset_id(value: Any, asset_records: dict[str, dict[str, Any]]) -> dict[str, str] | None:
    if not isinstance(value, str):
        return None
    for asset_id in asset_records:
        if value.endswith(f"/{asset_id}"):
            return {"type": "package", "assetId": asset_id}
    return None


def convert_scheduler_config(value: Any) -> dict[str, int]:
    if not isinstance(value, dict):
        return {"freeActivityDelayMs": 20000, "freeActivityDelayJitterMs": 2000}
    return {
        "freeActivityDelayMs": positive_int(value.get("idleRestDelayMs"), 20000),
        "freeActivityDelayJitterMs": non_negative_int(value.get("idleRestDelayJitterMs"), 2000),
    }


def write_directory(entries: dict[str, bytes], output: Path, *, overwrite: bool = False) -> None:
    if output.exists():
        if not overwrite:
            raise FileExistsError(f"Output directory already exists: {output}")
        if not output.is_dir():
            raise ZpetError(f"Output path exists but is not a directory: {output}")
        shutil.rmtree(output)
    for path, data in entries.items():
        target = output / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


def is_safe_entry_path(path: str) -> bool:
    return (
        bool(path)
        and len(path) <= PATH_MAX_LENGTH
        and not path.startswith("/")
        and "\\" not in path
        and "\0" not in path
        and URL_PROTOCOL_RE.match(path) is None
        and all(segment and segment not in {".", ".."} for segment in path.split("/"))
    )


def is_safe_asset_path(path: str) -> bool:
    return path.startswith(ASSET_PATH_PREFIX) and is_safe_entry_path(path) and PACKAGE_ASSET_PATH_RE.fullmatch(path) is not None


def is_safe_asset_id(asset_id: str) -> bool:
    return bool(asset_id) and len(asset_id) <= ASSET_ID_MAX_LENGTH and PACKAGE_ASSET_ID_RE.fullmatch(asset_id) is not None


def is_matching_asset_mime(path: str, mime: str) -> bool:
    normalized = path.lower()
    return (normalized.endswith(".png") and mime == "image/png") or (normalized.endswith(".webp") and mime == "image/webp")


def sanitize_metadata_text(value: Any, max_length: int, *, required: bool) -> str | None:
    if value is None and not required:
        return None
    if not isinstance(value, str):
        if required:
            raise ZpetError("Required metadata text is missing.")
        return None
    text = value.strip()
    if not text:
        if required:
            raise ZpetError("Required metadata text is empty.")
        return None
    if len(text) > max_length:
        raise ZpetError(f"Metadata text exceeds {max_length} characters.")
    if any(ord(char) < 32 or ord(char) == 127 for char in text):
        raise ZpetError("Metadata text contains control characters.")
    if URL_PROTOCOL_RE.match(text) or ABSOLUTE_PATH_RE.match(text) or SENSITIVE_TEXT_RE.search(text):
        raise ZpetError("Metadata text contains a URL, local path, or sensitive-looking value.")
    return text


def read_image_dimensions(data: bytes, mime: str) -> tuple[int, int] | None:
    if mime == "image/png":
        return read_png_dimensions(data)
    if mime == "image/webp":
        return read_webp_dimensions(data)
    return None


def read_png_dimensions(data: bytes) -> tuple[int, int] | None:
    if (
        len(data) < 24
        or data[:8] != b"\x89PNG\r\n\x1a\n"
        or int.from_bytes(data[8:12], "big") != 13
        or data[12:16] != b"IHDR"
    ):
        return None
    return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")


def read_webp_dimensions(data: bytes) -> tuple[int, int] | None:
    if len(data) < 16 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    chunk_type = data[12:16]
    if chunk_type == b"VP8X":
        if len(data) < 30:
            return None
        return int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1
    if chunk_type == b"VP8 " and len(data) >= 30 and data[23:26] == b"\x9d\x01\x2a":
        width = int.from_bytes(data[26:28], "little") & 0x3FFF
        height = int.from_bytes(data[28:30], "little") & 0x3FFF
        return width, height
    if chunk_type == b"VP8L" and len(data) >= 25 and data[20] == 0x2F:
        width = (((data[22] & 0x3F) << 8) | data[21]) + 1
        height = (((data[24] & 0x0F) << 10) | (data[23] << 2) | ((data[22] & 0xC0) >> 6)) + 1
        return width, height
    return None


def create_metadata_id(name: str) -> str:
    normalized = re.sub(r"[^a-z0-9._~-]+", "-", name.strip().lower())
    normalized = normalized.strip("-")[:METADATA_TEXT_MAX_LENGTH]
    return normalized or f"legacy-{stable_hash_string(name)}"


def stable_hash_string(value: str) -> str:
    hash_value = 0
    for character in value:
        hash_value = (hash_value * 31 + ord(character)) & 0xFFFFFFFF
    return format(hash_value, "x")


def unique_id(candidate: str, used: set[str]) -> str:
    result = candidate
    index = 2
    while result in used:
        result = f"{candidate}-{index}"
        index += 1
    used.add(result)
    return result


def positive_int(value: Any, fallback: int) -> int:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return fallback
    return round(number) if number > 0 else fallback


def non_negative_int(value: Any, fallback: int) -> int:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return fallback
    return round(number) if number >= 0 else fallback


def _source_kind_for_path(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".zip":
        return "zip"
    if suffix == ".zpet":
        return "zpet"
    return "archive"
