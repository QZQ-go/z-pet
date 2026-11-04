"""Bounded app adapter for the pinned standard-library zpet v2 assembler."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat
import sys


MAX_CONFIG_BYTES = 64 * 1024
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_TOTAL_IMAGE_BYTES = 64 * 1024 * 1024
OUTPUT_NAME = "package.zpet"
REPORT_NAME = "package.report.json"
CONFIG_NAME = ".zpet-authoring-config.json"
RECEIPT_FORMAT = "zpet-authoring-output"
REPORT_FORMAT = "zpet-authoring-report"


class AdapterError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _write_public_report(path: Path, source: object, *, error_code: str | None = None) -> None:
    """Replace upstream diagnostics with a small report that contains no host paths."""
    report: dict[str, object] = {
        "format": REPORT_FORMAT,
        "version": 1,
        "ok": error_code is None,
    }
    if error_code is not None:
        report["error"] = {"code": error_code}
    elif isinstance(source, dict):
        metadata = source.get("metadata")
        if isinstance(metadata, dict):
            report["metadata"] = {
                key: value[:256]
                for key, value in metadata.items()
                if key in {"id", "name", "version"} and isinstance(value, str)
            }
        for key in ("bytes", "assetCount", "actionGroupCount", "routeCount", "galleryCount"):
            value = source.get(key)
            if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 2**53 - 1:
                report[key] = value
        digest = source.get("sha256")
        if isinstance(digest, str) and len(digest) == 64 and all(char in "0123456789abcdef" for char in digest):
            report["sha256"] = digest
        report["artifactPath"] = OUTPUT_NAME
        report["canonicalValidation"] = "passed"
    try:
        path.write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    except OSError:
        pass


def _safe_image_path(value: object, label: str, root: Path) -> tuple[str, int]:
    if not isinstance(value, str) or "\\" in value:
        raise AdapterError("image-path-out-of-scope")
    raw_parts = value.split("/")
    if len(raw_parts) != 2 or any(part in {"", ".", ".."} for part in raw_parts):
        raise AdapterError("image-path-out-of-scope")
    relative = PurePosixPath(value)
    if relative.is_absolute() or len(relative.parts) != 2 or relative.parts[0] != "inputs":
        raise AdapterError("image-path-out-of-scope")
    name = relative.parts[1]
    if name in {"", ".", ".."} or any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise AdapterError("image-path-out-of-scope")
    if Path(name).suffix.lower() not in {".png", ".webp"}:
        raise AdapterError("unsupported-image")

    inputs = root / "inputs"
    try:
        if inputs.is_symlink() or not inputs.is_dir():
            raise AdapterError("image-path-out-of-scope")
        candidate = inputs / name
        info = candidate.lstat()
        if candidate.is_symlink() or not candidate.is_file():
            raise AdapterError("image-path-out-of-scope")
        resolved_root = root.resolve(strict=True)
        resolved = candidate.resolve(strict=True)
        if resolved.parent != (resolved_root / "inputs").resolve(strict=True):
            raise AdapterError("image-path-out-of-scope")
    except OSError as exc:
        raise AdapterError("image-not-found") from exc
    if info.st_size <= 0:
        raise AdapterError("invalid-image")
    if info.st_size > MAX_IMAGE_BYTES:
        raise AdapterError("image-too-large")
    return value, info.st_size


def _validate_images(config: dict[str, object], root: Path) -> None:
    images = config.get("images")
    if not isinstance(images, dict) or not images or len(images) > 64:
        raise AdapterError("invalid-config")
    paths: list[tuple[str, str]] = []
    for slot, value in images.items():
        if not isinstance(slot, str):
            raise AdapterError("invalid-config")
        paths.append((f"images.{slot}", value))
    avatar = config.get("avatar")
    if avatar is not None:
        if not isinstance(avatar, dict):
            raise AdapterError("invalid-config")
        for key in ("image", "sourceImage"):
            if avatar.get(key) is not None:
                paths.append((f"avatar.{key}", avatar[key]))

    total = 0
    for label, value in paths:
        _, size = _safe_image_path(value, label, root)
        total += size
        if total > MAX_TOTAL_IMAGE_BYTES:
            raise AdapterError("assets-too-large")


def _environment_path(name: str, *, directory: bool = False) -> Path:
    value = os.environ.get(name)
    if not value:
        raise AdapterError("authoring-component-unavailable")
    path = Path(value)
    try:
        info = path.lstat()
    except OSError as exc:
        raise AdapterError("authoring-component-unavailable") from exc
    if (
        not path.is_absolute()
        or path.is_symlink()
        or (directory and not stat.S_ISDIR(info.st_mode))
        or (not directory and not stat.S_ISREG(info.st_mode))
    ):
        raise AdapterError("authoring-component-unavailable")
    return path


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--config-chunk", action="append", required=True)
    arguments = parser.parse_args()
    if len(arguments.config_chunk) > 16 or any(
        not chunk or len(chunk.encode("utf-8")) > 4096 for chunk in arguments.config_chunk
    ):
        raise AdapterError("invalid-config")
    raw = "".join(arguments.config_chunk)
    encoded = raw.encode("utf-8")
    if not encoded or len(encoded) > MAX_CONFIG_BYTES:
        raise AdapterError("invalid-config")
    try:
        config = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AdapterError("invalid-config") from exc
    if not isinstance(config, dict) or config.get("format") != "zpet-authoring-config" or config.get("version") != 1:
        raise AdapterError("invalid-config")

    run_root = Path.cwd()
    _validate_images(config, run_root)
    component_root = _environment_path("ZPET_AUTHORING_COMPONENT_ROOT", directory=True)
    canonical_validator = _environment_path("ZPET_CANONICAL_VALIDATOR")
    node = _environment_path("ZPET_NODE")
    python_root = component_root / "python"
    if not python_root.is_dir():
        raise AdapterError("authoring-component-unavailable")
    sys.path.insert(0, str(python_root))

    from bgremove.zpet_v2 import AssembleOptions, ZpetAssembleError, assemble_run

    config_path = run_root / CONFIG_NAME
    output_path = run_root / OUTPUT_NAME
    report_path = run_root / REPORT_NAME
    if any(path.exists() or path.is_symlink() for path in (config_path, output_path, report_path)):
        raise AdapterError("output-exists")

    try:
        with config_path.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(raw)
            handle.write("\n")
        result = assemble_run(
            AssembleOptions(
                config_path=config_path,
                output=output_path,
                report_path=report_path,
                canonical_validator=canonical_validator,
                node=str(node),
            )
        )
        report = result.report
        canonical = report.get("canonicalValidation")
        if not isinstance(canonical, dict) or canonical.get("status") != "passed":
            output_path.unlink(missing_ok=True)
            raise AdapterError("canonical-validation-failed")
        _write_public_report(report_path, report)
        package_bytes = output_path.read_bytes()
        receipt = {
            "format": RECEIPT_FORMAT,
            "version": 1,
            "ok": True,
            "artifactPath": OUTPUT_NAME,
            "bytes": len(package_bytes),
            "sha256": hashlib.sha256(package_bytes).hexdigest(),
            "canonicalValidation": "passed",
            "metadata": report.get("metadata"),
            "assetCount": report.get("assetCount"),
            "actionGroupCount": report.get("actionGroupCount"),
            "routeCount": report.get("routeCount"),
            "galleryCount": report.get("galleryCount"),
        }
        print(json.dumps(receipt, ensure_ascii=False, separators=(",", ":")))
        return 0
    except AdapterError as exc:
        _write_public_report(report_path, None, error_code=exc.code)
        print(json.dumps({"format": RECEIPT_FORMAT, "version": 1, "ok": False, "code": exc.code}, separators=(",", ":")))
        return 1
    except ZpetAssembleError as exc:
        _write_public_report(report_path, None, error_code=exc.code)
        print(json.dumps({"format": RECEIPT_FORMAT, "version": 1, "ok": False, "code": exc.code}, separators=(",", ":")))
        return 1
    except OSError:
        _write_public_report(report_path, None, error_code="authoring-io-failed")
        print(json.dumps({"format": RECEIPT_FORMAT, "version": 1, "ok": False, "code": "authoring-io-failed"}, separators=(",", ":")))
        return 1
    except Exception:
        _write_public_report(report_path, None, error_code="authoring-assembly-failed")
        print(json.dumps({"format": RECEIPT_FORMAT, "version": 1, "ok": False, "code": "authoring-assembly-failed"}, separators=(",", ":")))
        return 1
    finally:
        config_path.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AdapterError as error:
        print(json.dumps({"format": RECEIPT_FORMAT, "version": 1, "ok": False, "code": error.code}, separators=(",", ":")))
        raise SystemExit(1)
