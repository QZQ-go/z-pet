"""Bounded app adapter for the pinned v3/v4 package assembler.

Project mode (ZP-2026-0181): when the host sets ``ZPET_AUTHORING_PROJECT_ROOT``
to an authorized creative project, the editable project is written in place —
``authoring.json``, ``picture/``, ``assets/source/``, ``records/`` and the
versioned package under ``exports/`` — and existing files are never replaced
except the current pictures and config of the build that produced a new export.
Without the variable the adapter keeps writing a fresh ``project/`` beside the
package inside the run directory.
"""

from __future__ import annotations

import argparse
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import posixpath
import re
import shutil
import stat
import sys


MAX_INLINE_CONFIG_BYTES = 64 * 1024
MAX_PROJECT_CONFIG_BYTES = 2 * 1024 * 1024
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMAGE_COUNT = 2048
MAX_TOTAL_IMAGE_BYTES = 512 * 1024 * 1024
OUTPUT_NAME = "package.zpet"
REPORT_NAME = "package.report.json"
CONFIG_NAME = ".zpet-authoring-config.json"
RECEIPT_FORMAT = "zpet-authoring-output"
REPORT_FORMAT = "zpet-authoring-report"
PROJECT_ENV = "ZPET_AUTHORING_PROJECT_ROOT"
PROJECT_CONFIG = "authoring.json"
PICTURE_DIRECTORY = "picture"
SOURCE_DIRECTORY = "assets/source"
EXPORTS_DIRECTORY = "exports"
RECORDS_DIRECTORY = "records"
RECORD_FILE = "制作记录.md"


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
        current = _with_picture_paths(config)
        for source in _image_paths(config):
            name = PurePosixPath(source).name
            for directory in ("assets/source", "picture"):
                shutil.copyfile(root / source, temporary / directory / name)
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


def _project_root() -> Path | None:
    value = os.environ.get(PROJECT_ENV)
    if not value:
        return None
    path = Path(value)
    try:
        info = path.lstat()
    except OSError as exc:
        raise AdapterError("project-unavailable") from exc
    if not path.is_absolute() or path.is_symlink() or not stat.S_ISDIR(info.st_mode):
        raise AdapterError("project-unavailable")
    return path


def _parse_config(raw: str, max_bytes: int = MAX_PROJECT_CONFIG_BYTES) -> dict[str, object]:
    encoded = raw.encode("utf-8")
    if not encoded or len(encoded) > max_bytes:
        raise AdapterError("invalid-config")
    try:
        config = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AdapterError("invalid-config") from exc
    if not isinstance(config, dict) or config.get("format") != "zpet-authoring-config" or config.get("version") != 1:
        raise AdapterError("invalid-config")
    return config


def _load_config(chunks: list[str] | None, project: Path | None) -> dict[str, object]:
    """Project mode reads the project's own config; supplied chunks must agree with it."""
    supplied = None
    if chunks:
        if len(chunks) > 16 or any(not chunk or len(chunk.encode("utf-8")) > 4096 for chunk in chunks):
            raise AdapterError("invalid-config")
        supplied = _parse_config("".join(chunks), MAX_INLINE_CONFIG_BYTES)
    if project is None:
        if supplied is None:
            raise AdapterError("invalid-config")
        return supplied
    path = project / PROJECT_CONFIG
    if path.is_symlink():
        raise AdapterError("project-unavailable")
    if path.exists():
        try:
            with path.open("rb") as source:
                data = source.read(MAX_PROJECT_CONFIG_BYTES + 1)
            if len(data) > MAX_PROJECT_CONFIG_BYTES:
                raise AdapterError("invalid-config")
            raw = data.decode("utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            raise AdapterError("project-unavailable") from exc
        existing = _parse_config(raw)
        # `inputs/<name>` and `picture/<name>` name the same image: a build
        # repeating the stored config is not a conflict.
        if supplied is not None and _with_picture_paths(supplied) != _with_picture_paths(existing):
            raise AdapterError("project-config-conflict")
        return existing
    if supplied is None:
        raise AdapterError("missing-config")
    return supplied


def _ensure_directory(project: Path, relative: str) -> Path:
    """Create a standard directory below the project; never follow a link."""
    current = project
    for part in PurePosixPath(relative).parts:
        current = current / part
        if current.is_symlink():
            raise AdapterError("project-unavailable")
        if current.exists():
            if not current.is_dir():
                raise AdapterError("project-unavailable")
        else:
            current.mkdir()
    return current


def _copy_exclusive(source: Path, target: Path) -> None:
    with source.open("rb") as reader, target.open("xb") as writer:
        shutil.copyfileobj(reader, writer)


def _copy_replace(source: Path, target: Path) -> None:
    """The current picture follows the build that produced a new export."""
    temporary = target.with_name(f".{target.name}.building")
    try:
        with source.open("rb") as reader, temporary.open("xb") as writer:
            shutil.copyfileobj(reader, writer)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


def _write_if_absent(path: Path, text: str) -> None:
    """An entry the user or a pet already wrote is theirs: only create when missing."""
    if path.is_symlink():
        raise AdapterError("project-unavailable")
    try:
        with path.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
    except FileExistsError:
        pass


def _write_if_changed(path: Path, text: str) -> None:
    if path.is_symlink():
        raise AdapterError("project-unavailable")
    if path.exists():
        try:
            if path.read_text(encoding="utf-8") == text:
                return
        except (OSError, UnicodeDecodeError) as exc:
            raise AdapterError("project-unavailable") from exc
    temporary = path.with_name(f".{path.name}.building")
    try:
        with temporary.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def _clip_pages(config: dict[str, object]) -> list[list[str]]:
    """Only inline declarations can refer to files in the authorized snapshot.
    Reading an external clip.json is a feature of the standalone CLI only.
    """
    clips = config.get("clips", {})
    if not isinstance(clips, dict):
        raise AdapterError("invalid-config")
    result = []
    for clip in clips.values():
        pages = clip.get("pages") if isinstance(clip, dict) else None
        if not isinstance(pages, list) or not pages or not all(isinstance(page, str) for page in pages):
            raise AdapterError("invalid-config")
        result.append(pages)
    return result


def _image_paths(config: dict[str, object]) -> list[str]:
    paths = set(config.get("images", {}).values()) | set(config.get("assets", {}).values())
    avatar = config.get("avatar")
    if isinstance(avatar, dict):
        paths.update(avatar[key] for key in ("image", "sourceImage") if avatar.get(key) is not None)
    for pages in _clip_pages(config):
        paths.update(pages)
    return sorted(paths)


def _with_picture_paths(config: dict[str, object]) -> dict[str, object]:
    """The stored form: every image reference points at the project's current picture."""
    current = json.loads(json.dumps(config))
    for field in ("images", "assets"):
        if field in config:
            current[field] = {key: f"picture/{PurePosixPath(value).name}" for key, value in config[field].items()}
    if isinstance(current.get("avatar"), dict):
        for key in ("image", "sourceImage"):
            if current["avatar"].get(key) is not None:
                current["avatar"][key] = f"picture/{PurePosixPath(current['avatar'][key]).name}"
    for pages in _clip_pages(current):
        pages[:] = [f"picture/{PurePosixPath(page).name}" for page in pages]
    return current


def _stage_project_pictures(project: Path, config: dict[str, object], run_root: Path) -> None:
    """The upstream assembler resolves image paths beside the config file: copy the
    project's current pictures that this build references into the run directory."""
    referenced = [source for source in _image_paths(config) if PurePosixPath(source).parts[0] == PICTURE_DIRECTORY]
    if not referenced:
        return
    staged = run_root / PICTURE_DIRECTORY
    staged.mkdir(exist_ok=True)
    for source in referenced:
        _copy_replace(project / source, staged / PurePosixPath(source).name)


def _publish_to_project(project: Path, config: dict[str, object], export_name: str, run_root: Path) -> None:
    """Write the build into the project in place. Nothing of the user's is replaced
    except the current pictures and the config of the build that made a new export."""
    picture = _ensure_directory(project, PICTURE_DIRECTORY)
    source_directory = _ensure_directory(project, SOURCE_DIRECTORY)
    exports = _ensure_directory(project, EXPORTS_DIRECTORY)
    records = _ensure_directory(project, RECORDS_DIRECTORY)
    for source in _image_paths(config):
        name = PurePosixPath(source).name
        if PurePosixPath(source).parts[0] != "inputs":
            continue
        run_image = run_root / source
        _copy_replace(run_image, picture / name)
        history = source_directory / name
        if history.is_symlink():
            raise AdapterError("project-unavailable")
        if not history.exists():
            _copy_exclusive(run_image, history)
        elif hashlib.sha256(history.read_bytes()).digest() != hashlib.sha256(run_image.read_bytes()).digest():
            # Keep the earlier source as history; a changed image gets its own name.
            digest = hashlib.sha256(run_image.read_bytes()).hexdigest()[:8]
            _copy_exclusive(run_image, source_directory / f"{Path(name).stem}-{digest}{Path(name).suffix.lower()}")
    _write_if_changed(
        project / PROJECT_CONFIG,
        json.dumps(_with_picture_paths(config), ensure_ascii=False, indent=2) + "\n",
    )
    _write_if_absent(
        project / "README.md",
        "# 桌宠创作工程\n\n当前配置：`authoring.json`；当前成品：`picture/`；输入历史：`assets/source/`；导出包：`exports/`。\n\n"
        f"当前导出：`exports/{export_name}`。继续制作时修改 `authoring.json` 与 `picture/`，再用 `skill_run` 指定本工程重新组包："
        "版本号随导出递增，旧包保留。本文件可自由编辑，用来记录设定入口与续作说明。\n",
    )
    if not (project / "planning").exists() and not (project / "planning").is_symlink():
        _ensure_directory(project, "planning")
        _write_if_absent(
            project / "planning/README.md",
            "# 当前设定\n\n角色、动作和个性配置见 `../authoring.json`；设定草稿与参考资料放在本目录。\n",
        )
    record = records / RECORD_FILE
    if record.is_symlink():
        raise AdapterError("project-unavailable")
    digest = hashlib.sha256((run_root / OUTPUT_NAME).read_bytes()).hexdigest()
    stamp = datetime.now().astimezone().strftime("%Y-%m-%d %H:%M %z")
    lines = [
        "\n" if record.exists() else f"# 制作记录\n\n每次导出追加一条；工作经过与决定也记在这里。\n\n",
        f"## {stamp} 导出 {export_name}\n\n",
        f"- 包 SHA-256：`{digest}`；canonical 校验：passed。\n",
        f"- 本次使用图片 {len(_image_paths(config))} 张，配置见 `../authoring.json`。\n",
    ]
    with record.open("a", encoding="utf-8", newline="\n") as handle:
        handle.write("".join(lines))
    _copy_exclusive(run_root / OUTPUT_NAME, exports / export_name)
    _copy_exclusive(run_root / REPORT_NAME, exports / f"{export_name}.report.json")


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


def _write_public_report(
    path: Path,
    source: object,
    *,
    error_code: str | None = None,
    export_path: str | None = None,
) -> None:
    """Replace upstream diagnostics with a small report that contains no host paths."""
    report: dict[str, object] = {
        "format": REPORT_FORMAT,
        "version": 1,
        "ok": error_code is None,
    }
    if export_path is not None and error_code is None:
        # Project-relative location of the published export; the host records it.
        report["exportPath"] = export_path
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
        for key in ("packageVersion", "bytes", "assetCount", "actionGroupCount", "routeCount", "galleryCount"):
            value = source.get(key)
            if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 2**53 - 1:
                report[key] = value
        budget = source.get("clipBudget")
        if isinstance(budget, dict):
            report["clipBudget"] = {
                key: budget[key] for key in (
                    "portraitCount", "portraitBytes", "pageCount", "pageBytes", "frameCount",
                    "pagePixels", "peakDecodedPageBytes", "maskBytes",
                ) if type(budget.get(key)) is int and 0 <= budget[key] <= 2**53 - 1
            }
        digest = source.get("sha256")
        if isinstance(digest, str) and len(digest) == 64 and all(char in "0123456789abcdef" for char in digest):
            report["sha256"] = digest
        report["artifactPath"] = OUTPUT_NAME
        report["canonicalValidation"] = "passed"
    try:
        path.write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    except OSError:
        pass


def _safe_image_path(value: object, label: str, root: Path, project: Path | None = None) -> tuple[str, int]:
    if not isinstance(value, str) or "\\" in value:
        raise AdapterError("image-path-out-of-scope")
    raw_parts = value.split("/")
    if len(raw_parts) != 2 or any(part in {"", ".", ".."} for part in raw_parts):
        raise AdapterError("image-path-out-of-scope")
    relative = PurePosixPath(value)
    if relative.is_absolute() or len(relative.parts) != 2:
        raise AdapterError("image-path-out-of-scope")
    # Inputs come from this run's snapshot; in project mode the project's own
    # current pictures are accepted as well.
    if relative.parts[0] == "inputs":
        directory = root / "inputs"
    elif relative.parts[0] == PICTURE_DIRECTORY and project is not None:
        directory = project / PICTURE_DIRECTORY
    else:
        raise AdapterError("image-path-out-of-scope")
    name = relative.parts[1]
    if name in {"", ".", ".."} or any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise AdapterError("image-path-out-of-scope")
    if Path(name).suffix.lower() not in {".png", ".webp"}:
        raise AdapterError("unsupported-image")

    try:
        if directory.is_symlink() or not directory.is_dir():
            raise AdapterError("image-path-out-of-scope")
        candidate = directory / name
        info = candidate.lstat()
        if candidate.is_symlink() or not candidate.is_file():
            raise AdapterError("image-path-out-of-scope")
        if candidate.resolve(strict=True).parent != directory.resolve(strict=True):
            raise AdapterError("image-path-out-of-scope")
    except OSError as exc:
        raise AdapterError("image-not-found") from exc
    if info.st_size <= 0:
        raise AdapterError("invalid-image")
    if info.st_size > MAX_IMAGE_BYTES:
        raise AdapterError("image-too-large")
    return value, info.st_size


def _validate_images(config: dict[str, object], root: Path, project: Path | None = None) -> None:
    images = config.get("images", {})
    assets = config.get("assets", {})
    if not isinstance(images, dict) or not isinstance(assets, dict) or not images and not assets:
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

    for pages in _clip_pages(config):
        for value in pages:
            if PurePosixPath(value).suffix.lower() != ".webp":
                raise AdapterError("unsupported-image")
            paths.append(("clip-page", value))
    if len(paths) > MAX_IMAGE_COUNT:
        raise AdapterError("invalid-config")

    total = 0
    names = {}
    for label, value in paths:
        _, size = _safe_image_path(value, label, root, project)
        # Project snapshots flatten inputs/ and picture/ into the same directory.
        name = PurePosixPath(value).name.casefold()
        if names.setdefault(name, value) != value:
            raise AdapterError("image-name-conflict")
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
    parser.add_argument("--config-chunk", action="append")
    arguments = parser.parse_args()
    project = _project_root()
    config = _load_config(arguments.config_chunk, project)
    raw = json.dumps(config, ensure_ascii=False, indent=2)

    run_root = Path.cwd()
    if os.name == "nt":
        # The native snapshot root is already authorized. Only its filesystem
        # representation changes; user image paths still pass the checks below.
        run_root = Path(_extended_windows_absolute(str(run_root)))
        if project is not None:
            project = Path(_extended_windows_absolute(str(project)))
    _validate_images(config, run_root, project)
    export_name = _project_export_name(config)
    if project is not None:
        exports = project / EXPORTS_DIRECTORY
        if exports.is_symlink():
            raise AdapterError("project-unavailable")
        if any((exports / name).exists() or (exports / name).is_symlink() for name in (export_name, f"{export_name}.report.json")):
            # A version is exported once; changed content needs a new version.
            raise AdapterError("output-exists")
        _stage_project_pictures(project, config, run_root)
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
        if project is None:
            _write_public_report(report_path, report)
            export_path = _write_project(run_root, config, export_name)
            project_path = "project"
        else:
            _write_public_report(report_path, report, export_path=f"{EXPORTS_DIRECTORY}/{export_name}")
            _publish_to_project(project, config, export_name, run_root)
            try:
                project_path = PurePosixPath(Path(os.path.relpath(project, run_root)).as_posix()).as_posix()
            except ValueError:
                # Different drives on Windows: report the absolute location.
                project_path = project.as_posix()
            export_path = posixpath.join(project_path, EXPORTS_DIRECTORY, export_name)
        package_bytes = output_path.read_bytes()
        receipt = {
            "format": RECEIPT_FORMAT,
            "version": 1,
            "ok": True,
            "artifactPath": OUTPUT_NAME,
            "bytes": len(package_bytes),
            "sha256": hashlib.sha256(package_bytes).hexdigest(),
            "canonicalValidation": "passed",
            "projectPath": project_path,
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
