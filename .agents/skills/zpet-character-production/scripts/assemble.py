"""Bounded app adapter for the pinned standard-library zpet v2 assembler."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import shutil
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


def _project_export_name(config: dict[str, object]) -> str:
    metadata = config.get("metadata")
    if not isinstance(metadata, dict):
        raise AdapterError("invalid-config")
    version = metadata.get("version")
    if not isinstance(version, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+\-]{0,63}", version):
        raise AdapterError("invalid-export-version")
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', "_", str(metadata.get("name", "pet")))
    name = name.encode("utf-8")[:120].decode("utf-8", errors="ignore").strip(" .") or "pet"
    return f"{name}-v{version}.zpet"


def _write_project(root: Path, config: dict[str, object], export_name: str) -> str:
    """Persist a portable continuation project, with independent history copies."""
    project = root / "project"
    temporary = root / ".project-building"
    if any(path.exists() or path.is_symlink() for path in (project, temporary)):
        raise AdapterError("output-exists")
    temporary.mkdir()
    try:
        for directory in ("assets/source", "picture", "planning", "records", "exports"):
            (temporary / directory).mkdir(parents=True, exist_ok=True)
        current = json.loads(json.dumps(config))
        paths = set(config.get("images", {}).values()) | set(config.get("assets", {}).values())
        avatar = config.get("avatar")
        if isinstance(avatar, dict):
            paths.update(avatar[key] for key in ("image", "sourceImage") if avatar.get(key) is not None)
        for source in sorted(paths):
            name = PurePosixPath(source).name
            for directory in ("assets/source", "picture"):
                shutil.copyfile(root / source, temporary / directory / name)
        for field in ("images", "assets"):
            if field in config:
                current[field] = {key: f"picture/{PurePosixPath(value).name}" for key, value in config[field].items()}
        if isinstance(current.get("avatar"), dict):
            for key in ("image", "sourceImage"):
                if current["avatar"].get(key) is not None:
                    current["avatar"][key] = f"picture/{PurePosixPath(current['avatar'][key]).name}"
        (temporary / "authoring.json").write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        (temporary / "planning/README.md").write_text("# 当前设定\n\n当前角色、动作和个性配置见 `../authoring.json`；继续制作时先阅读该文件与工作记录。\n", encoding="utf-8")
        (temporary / "README.md").write_text(
            "# 桌宠创作工程\n\n当前配置：`authoring.json`；当前成品：`picture/`；输入历史：`assets/source/`。\n\n"
            f"当前导出：`exports/{export_name}`，版本与包内 metadata.version 一致。\n\n"
            "继续制作时保留 assets 与旧 exports，将选定图片复制到 picture，并更新配置。应用内续作需先将选定图片交接到 authoring/inputs，再用新一次 skill_run 确认快照构包；本目录不授予额外文件权限。\n",
            encoding="utf-8",
        )
        digest = hashlib.sha256((root / OUTPUT_NAME).read_bytes()).hexdigest()
        (temporary / "records/制作记录.md").write_text(
            "# 制作记录\n\n使用本次授权输入组装；图片历史与当前成品为独立副本。\n\n"
            f"包 SHA-256：`{digest}`；canonical 校验：passed。实际配置、persona/lore 与图片对应见 authoring.json。\n",
            encoding="utf-8",
        )
        shutil.copyfile(root / OUTPUT_NAME, temporary / "exports" / export_name)
        shutil.copyfile(root / REPORT_NAME, temporary / "exports" / f"{export_name}.report.json")
        temporary.rename(project)
    finally:
        if temporary.exists():
            shutil.rmtree(temporary)
    return f"project/exports/{export_name}"


class AdapterError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _extended_windows_absolute(value: str) -> str:
    """Keep trusted native roots usable beyond MAX_PATH without changing scope."""
    path = PureWindowsPath(value)
    if not path.is_absolute():
        raise AdapterError("authoring-root-unavailable")
    normalized = str(path)
    if normalized.startswith("\\\\?\\"):
        return normalized
    if normalized.startswith("\\\\"):
        return "\\\\?\\UNC\\" + normalized[2:]
    return "\\\\?\\" + normalized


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
    images = config.get("images", {})
    assets = config.get("assets", {})
    if not isinstance(images, dict) or not isinstance(assets, dict) or not images and not assets or len(images) + len(assets) > 64:
        raise AdapterError("invalid-config")
    paths: list[tuple[str, str]] = []
    for slot, value in [*images.items(), *assets.items()]:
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
    if os.name == "nt":
        # The native snapshot root is already authorized. Only its filesystem
        # representation changes; user image paths still pass the checks below.
        run_root = Path(_extended_windows_absolute(str(run_root)))
    _validate_images(config, run_root)
    export_name = _project_export_name(config)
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
    if any(path.exists() or path.is_symlink() for path in (config_path, output_path, report_path, run_root / "project", run_root / ".project-building")):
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
        export_path = _write_project(run_root, config, export_name)
        package_bytes = output_path.read_bytes()
        receipt = {
            "format": RECEIPT_FORMAT,
            "version": 1,
            "ok": True,
            "artifactPath": OUTPUT_NAME,
            "bytes": len(package_bytes),
            "sha256": hashlib.sha256(package_bytes).hexdigest(),
            "canonicalValidation": "passed",
            "projectPath": "project",
            "exportPath": export_path,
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
