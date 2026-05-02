# Z-Pet Tool API Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `zpet-generate` command to `tools/z-pet-tool` that calls the deployed qzq-aigc-platform HTTP API to generate raw Z-Pet PNG assets, ready for the existing WebP/background-removal export workflow.

**Architecture:** Keep image generation inside the offline Python asset-production submodule. The new command reuses the existing platform API shape: login, upload reference image, create generation jobs, poll jobs, download generated PNGs, and write a sanitized manifest. The Tauri runtime remains isolated and continues to consume only installed `png`/`webp` assets through existing asset store and appearance config boundaries.

**Tech Stack:** Python 3.11+, `uv`, `httpx`, `pytest`, existing `bgremove` package, qzq-aigc-platform HTTP API.

---

## Boundary Rules

- Do not modify `src/pet-runtime.ts`, `src/pet-image-manager.ts`, or other runtime files for this feature.
- Do not store API passwords, bearer tokens, or generated access tokens in code, tests, manifests, docs, or suite packages.
- The deployed API base URL may be a default CLI value; credentials must come from `ZPET_API_EMAIL` / `ZPET_API_PASSWORD` or explicit CLI flags at runtime.
- Generated raw PNGs remain authoring artifacts. The existing `bgremove-pet-export` command remains the WebP/transparent export step.
- Manifest paths must be relative to the generation output root where possible; avoid persisting `/Users/...` input/output absolute paths.

## File Structure

- Create: `tools/z-pet-tool/bgremove/generate.py` — pure-ish generation planning, prompt parsing, API client, polling, downloads, sanitized manifest writing.
- Create: `tools/z-pet-tool/bgremove/generate_cli.py` — argparse command wrapper for `zpet-generate`.
- Create: `tools/z-pet-tool/tests/test_generate.py` — unit tests for prompt parsing, plan output, API payloads, polling, and manifest redaction.
- Modify: `tools/z-pet-tool/pyproject.toml` — add `httpx` dependency and `zpet-generate` script entry.
- Modify: `tools/z-pet-tool/README.md` — document generation + export workflow without writing real credentials.

## Task 1: Add generation planning primitives

**Files:**
- Create: `tools/z-pet-tool/bgremove/generate.py`
- Test: `tools/z-pet-tool/tests/test_generate.py`

- [ ] **Step 1: Write tests for prompt parsing and output planning**

Add `tools/z-pet-tool/tests/test_generate.py`:

```python
from pathlib import Path

from bgremove import generate


def test_parse_prompt_markdown_extracts_named_blocks() -> None:
    markdown = """
## 通套 Prompt 母版

### 不应读取

```text
母版 prompt
```

## 按已命名套组整理的 Prompt 清单

### 工作态

```text
使用图中角色，让人物工作。
```

### 表情-生气

```text
使用输入图中的角色，让角色生气。
```
"""

    prompts = generate.parse_prompt_markdown(markdown)

    assert [(item.name, item.prompt) for item in prompts] == [
        ("工作态", "使用图中角色，让人物工作。"),
        ("表情-生气", "使用输入图中的角色，让角色生气。"),
    ]


def test_build_generation_plan_defaults_to_nested_png_outputs(tmp_path: Path) -> None:
    character = generate.CharacterImage(name="Q版甘雨", image_path=tmp_path / "Q版甘雨.jpg")
    prompt = generate.PromptItem(name="休息态-玩手机", prompt="玩手机 prompt")

    plan = generate.build_generation_plan(
        characters=[character],
        prompts=[prompt],
        output_root=tmp_path / "桌宠原图",
        repeat_count=3,
        flat_output=False,
    )

    assert [item.output_path for item in plan] == [
        tmp_path / "桌宠原图" / "Q版甘雨" / "休息态-玩手机" / "01.png",
        tmp_path / "桌宠原图" / "Q版甘雨" / "休息态-玩手机" / "02.png",
        tmp_path / "桌宠原图" / "Q版甘雨" / "休息态-玩手机" / "03.png",
    ]


def test_build_generation_plan_can_write_flat_outputs(tmp_path: Path) -> None:
    character = generate.CharacterImage(name="Q版甘雨", image_path=tmp_path / "Q版甘雨.jpg")
    prompt = generate.PromptItem(name="工作态", prompt="工作 prompt")

    plan = generate.build_generation_plan(
        characters=[character],
        prompts=[prompt],
        output_root=tmp_path / "Q版甘雨",
        repeat_count=2,
        flat_output=True,
    )

    assert [item.output_path for item in plan] == [
        tmp_path / "Q版甘雨" / "Q版甘雨（工作态）.png",
        tmp_path / "Q版甘雨" / "Q版甘雨（工作态-2）.png",
    ]
```

- [ ] **Step 2: Run tests and verify failure**

Run from `tools/z-pet-tool`:

```bash
uv run pytest tests/test_generate.py -q
```

Expected: FAIL because `bgremove.generate` does not exist.

- [ ] **Step 3: Implement planning primitives**

Create `tools/z-pet-tool/bgremove/generate.py` with:

```python
from __future__ import annotations

import re
from pathlib import Path
from typing import NamedTuple


DEFAULT_API_BASE_URL = "http://192.168.31.8:8000"
DEFAULT_REPEAT_COUNT = 3
DEFAULT_RATIO = "3:4"
DEFAULT_RESOLUTION = "4K"
DEFAULT_MODEL = "banana pro"
PROMPT_SECTION_ANCHOR = "## 按已命名套组整理的 Prompt 清单"
LONG_HEPHAESTUS_TAG = "【Hephaestus 新增建议】"
SHORT_HEPHAESTUS_TAG = "【Hephaestu】"


class PromptItem(NamedTuple):
    name: str
    prompt: str


class CharacterImage(NamedTuple):
    name: str
    image_path: Path


class PlannedOutput(NamedTuple):
    character: CharacterImage
    prompt_name: str
    prompt: str
    repeat_index: int
    output_path: Path


def safe_path_segment(value: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", value.strip())
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"_+", "_", cleaned)
    return cleaned.strip(" ._") or "untitled"


def normalize_prompt_name(value: str) -> str:
    return value.strip().replace(LONG_HEPHAESTUS_TAG, SHORT_HEPHAESTUS_TAG)


def parse_prompt_markdown(markdown: str) -> list[PromptItem]:
    start = markdown.find(PROMPT_SECTION_ANCHOR)
    if start == -1:
        raise ValueError(f"Prompt markdown missing section: {PROMPT_SECTION_ANCHOR}")

    section = markdown[start + len(PROMPT_SECTION_ANCHOR) :]
    pattern = re.compile(r"^###\s+(.+?)\s*\n+```text\n(.*?)\n```", re.MULTILINE | re.DOTALL)
    prompts: list[PromptItem] = []
    for match in pattern.finditer(section):
        name = normalize_prompt_name(match.group(1))
        prompt = match.group(2).strip()
        if prompt:
            prompts.append(PromptItem(name=name, prompt=prompt))
    if not prompts:
        raise ValueError("No prompt text blocks found in prompt markdown")
    return prompts


def discover_character_images(characters_dir: Path) -> list[CharacterImage]:
    if not characters_dir.exists():
        raise FileNotFoundError(f"Character directory does not exist: {characters_dir}")
    characters = [
        CharacterImage(name=path.stem, image_path=path)
        for path in sorted(characters_dir.iterdir(), key=lambda item: item.name)
        if path.is_file() and path.suffix.lower() == ".jpg"
    ]
    if not characters:
        raise ValueError(f"No .jpg character images found in: {characters_dir}")
    return characters


def filter_character_images(characters: list[CharacterImage], character_name: str | None) -> list[CharacterImage]:
    if character_name is None:
        return characters
    filtered = [character for character in characters if character.name == character_name]
    if filtered:
        return filtered
    available = ", ".join(character.name for character in characters)
    raise ValueError(f"Character not found: {character_name}. Available characters: {available}")


def build_generation_plan(
    *,
    characters: list[CharacterImage],
    prompts: list[PromptItem],
    output_root: Path,
    repeat_count: int,
    flat_output: bool,
) -> list[PlannedOutput]:
    if repeat_count < 1:
        raise ValueError("repeat_count must be >= 1")

    plan: list[PlannedOutput] = []
    for character in characters:
        character_dir = output_root / safe_path_segment(character.name)
        for prompt_item in prompts:
            prompt_dir = character_dir / safe_path_segment(prompt_item.name)
            for repeat_index in range(1, repeat_count + 1):
                if flat_output:
                    suffix = "" if repeat_index == 1 else f"-{repeat_index}"
                    output_path = output_root / f"{safe_path_segment(character.name)}（{safe_path_segment(prompt_item.name)}{suffix}）.png"
                else:
                    output_path = prompt_dir / f"{repeat_index:02d}.png"
                plan.append(
                    PlannedOutput(
                        character=character,
                        prompt_name=prompt_item.name,
                        prompt=prompt_item.prompt,
                        repeat_index=repeat_index,
                        output_path=output_path,
                    )
                )
    return plan
```

- [ ] **Step 4: Run tests and verify pass**

Run:

```bash
uv run pytest tests/test_generate.py -q
```

Expected: PASS for the three planning tests.

## Task 2: Add API client and polling behavior

**Files:**
- Modify: `tools/z-pet-tool/bgremove/generate.py`
- Test: `tools/z-pet-tool/tests/test_generate.py`
- Modify: `tools/z-pet-tool/pyproject.toml`

- [ ] **Step 1: Add `httpx` dependency**

Modify `tools/z-pet-tool/pyproject.toml` dependencies:

```toml
dependencies = [
    "httpx>=0.28.0",
    "pillow>=12.0.0",
    "rembg[cpu]>=2.0.67",
]
```

- [ ] **Step 2: Write API payload and polling tests**

Append to `tools/z-pet-tool/tests/test_generate.py`:

```python
import httpx


def test_api_client_creates_generation_jobs_with_zpet_payload(tmp_path: Path) -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.path == "/api/v1/jobs":
            payload = json_loads(request.content)
            assert payload["prompt"] == "工作 prompt"
            assert payload["count"] == 2
            assert payload["ratio"] == "3:4"
            assert payload["resolution"] == "4K"
            assert payload["model"] == "banana pro"
            assert payload["input_image_key"] == "character-key"
            assert payload["input_image_keys"] == ["character-key"]
            assert payload["source"] == "zpet-batch"
            return httpx.Response(200, json={"items": [{"id": "job-1"}, {"id": "job-2"}]})
        return httpx.Response(404)

    client = generate.ZPetApiClient(
        api_base_url="http://example.test",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    client.token = "token-value"

    job_ids = client.create_generation_jobs(
        prompt="工作 prompt",
        input_image_key="character-key",
        count=2,
        ratio="3:4",
        resolution="4K",
        model="banana pro",
        created_by="zpet-generate",
    )

    assert job_ids == ["job-1", "job-2"]
    assert requests[0].headers["Authorization"] == "Bearer token-value"


def test_wait_for_jobs_retries_transient_status() -> None:
    class FlakyApi:
        def __init__(self) -> None:
            self.calls = 0

        def get_job(self, job_id: str) -> dict[str, object]:
            self.calls += 1
            if self.calls == 1:
                request = httpx.Request("GET", f"http://example.test/jobs/{job_id}")
                response = httpx.Response(502, request=request)
                raise httpx.HTTPStatusError("bad gateway", request=request, response=response)
            return {"id": job_id, "status": "success", "asset": {"id": "asset-1"}}

    api = FlakyApi()

    jobs = generate.wait_for_jobs(
        api=api,
        job_ids=["job-1"],
        poll_interval_seconds=0,
        poll_timeout_seconds=5,
    )

    assert api.calls == 2
    assert jobs == [{"id": "job-1", "status": "success", "asset": {"id": "asset-1"}}]


def json_loads(data: bytes) -> dict[str, object]:
    import json

    loaded = json.loads(data.decode("utf-8"))
    assert isinstance(loaded, dict)
    return loaded
```

- [ ] **Step 3: Run tests and verify failure**

Run:

```bash
uv run pytest tests/test_generate.py -q
```

Expected: FAIL because `ZPetApiClient` and `wait_for_jobs` are not implemented.

- [ ] **Step 4: Implement API client and polling**

Append to `tools/z-pet-tool/bgremove/generate.py`:

```python
import json
import time

import httpx


TERMINAL_STATUSES = {"success", "failed", "canceled"}
TRANSIENT_POLL_STATUS_CODES = {408, 429, 500, 502, 503, 504}


class ZPetApiClient:
    def __init__(self, *, api_base_url: str, timeout_seconds: float = 60.0, http_client: httpx.Client | None = None) -> None:
        self.api_base_url = api_base_url.rstrip("/")
        self.client = http_client or httpx.Client(timeout=timeout_seconds, follow_redirects=True)
        self._owns_client = http_client is None
        self.token: str | None = None

    def close(self) -> None:
        if self._owns_client:
            self.client.close()

    def _headers(self) -> dict[str, str]:
        if self.token is None:
            return {}
        return {"Authorization": f"Bearer {self.token}"}

    def login(self, *, email: str, password: str) -> None:
        response = self.client.post(
            f"{self.api_base_url}/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        response.raise_for_status()
        self.token = str(response.json()["access_token"])

    def upload_character_image(self, image_path: Path) -> str:
        with image_path.open("rb") as image_file:
            response = self.client.post(
                f"{self.api_base_url}/api/v1/files/upload",
                headers=self._headers(),
                files={"file": (image_path.name, image_file, "image/jpeg")},
            )
        response.raise_for_status()
        return str(response.json()["object_key"])

    def create_generation_jobs(
        self,
        *,
        prompt: str,
        input_image_key: str,
        count: int,
        ratio: str,
        resolution: str,
        model: str,
        created_by: str,
    ) -> list[str]:
        response = self.client.post(
            f"{self.api_base_url}/api/v1/jobs",
            headers=self._headers(),
            json={
                "prompt": prompt,
                "count": count,
                "ratio": ratio,
                "resolution": resolution,
                "model": model,
                "input_image_key": input_image_key,
                "input_image_keys": [input_image_key],
                "source": "zpet-batch",
                "created_by": created_by,
            },
        )
        response.raise_for_status()
        return [str(item["id"]) for item in response.json()["items"]]

    def get_job(self, job_id: str) -> dict[str, object]:
        response = self.client.get(f"{self.api_base_url}/api/v1/jobs/{job_id}", headers=self._headers())
        response.raise_for_status()
        return dict(response.json())

    def download_asset(self, *, asset_id: str, output_path: Path) -> None:
        response = self.client.get(f"{self.api_base_url}/api/v1/files/asset-download/{asset_id}", headers=self._headers())
        response.raise_for_status()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(response.content)


def wait_for_jobs(
    *,
    api,
    job_ids: list[str],
    poll_interval_seconds: float,
    poll_timeout_seconds: float,
) -> list[dict[str, object]]:
    deadline = time.monotonic() + poll_timeout_seconds
    latest: dict[str, dict[str, object]] = {}
    pending = set(job_ids)

    while pending and time.monotonic() < deadline:
        for job_id in list(pending):
            try:
                job = api.get_job(job_id)
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code in TRANSIENT_POLL_STATUS_CODES:
                    continue
                raise
            latest[job_id] = job
            status = str(job.get("status", ""))
            if status in TERMINAL_STATUSES:
                pending.remove(job_id)
        if pending:
            time.sleep(poll_interval_seconds)

    if pending:
        raise TimeoutError(f"Timed out waiting for jobs: {', '.join(sorted(pending))}")

    failed = [job for job in latest.values() if job.get("status") != "success"]
    if failed:
        failed_text = ", ".join(f"{job.get('id')}={job.get('status')}" for job in failed)
        raise RuntimeError(f"Some jobs did not succeed: {failed_text}")
    return [latest[job_id] for job_id in job_ids]
```

- [ ] **Step 5: Run tests and verify pass**

Run:

```bash
uv run pytest tests/test_generate.py -q
```

Expected: PASS for planning and API client tests.

## Task 3: Add sanitized run workflow and manifest

**Files:**
- Modify: `tools/z-pet-tool/bgremove/generate.py`
- Test: `tools/z-pet-tool/tests/test_generate.py`

- [ ] **Step 1: Write manifest redaction test**

Append to `tools/z-pet-tool/tests/test_generate.py`:

```python
def test_build_manifest_excludes_credentials_tokens_and_absolute_paths(tmp_path: Path) -> None:
    output_root = tmp_path / "out"
    character = generate.CharacterImage(name="Q版甘雨", image_path=tmp_path / "refs" / "Q版甘雨.jpg")
    planned = generate.PlannedOutput(
        character=character,
        prompt_name="工作态",
        prompt="工作 prompt",
        repeat_index=1,
        output_path=output_root / "Q版甘雨" / "工作态" / "01.png",
    )

    manifest = generate.build_manifest(
        api_base_url="http://192.168.31.8:8000",
        output_root=output_root,
        repeat_count=1,
        ratio="3:4",
        resolution="4K",
        model="banana pro",
        records=[
            generate.GenerationRecord(
                planned_output=planned,
                job_id="job-1",
                asset_id="asset-1",
            )
        ],
    )

    rendered = generate.render_manifest_json(manifest)

    assert "password" not in rendered.lower()
    assert "token" not in rendered.lower()
    assert str(tmp_path) not in rendered
    assert manifest["characters"]["Q版甘雨"]["prompts"]["工作态"][0]["output_path"] == "Q版甘雨/工作态/01.png"
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
uv run pytest tests/test_generate.py::test_build_manifest_excludes_credentials_tokens_and_absolute_paths -q
```

Expected: FAIL because manifest helpers are not implemented.

- [ ] **Step 3: Implement manifest helpers**

Append to `tools/z-pet-tool/bgremove/generate.py`:

```python
class GenerationRecord(NamedTuple):
    planned_output: PlannedOutput
    job_id: str
    asset_id: str


def _relative_output_path(path: Path, output_root: Path) -> str:
    try:
        return path.relative_to(output_root).as_posix()
    except ValueError:
        return path.name


def build_manifest(
    *,
    api_base_url: str,
    output_root: Path,
    repeat_count: int,
    ratio: str,
    resolution: str,
    model: str,
    records: list[GenerationRecord],
) -> dict[str, object]:
    characters: dict[str, dict[str, object]] = {}
    for record in records:
        planned = record.planned_output
        character_entry = characters.setdefault(planned.character.name, {"prompts": {}})
        prompts = character_entry["prompts"]
        assert isinstance(prompts, dict)
        prompt_outputs = prompts.setdefault(planned.prompt_name, [])
        assert isinstance(prompt_outputs, list)
        prompt_outputs.append(
            {
                "job_id": record.job_id,
                "asset_id": record.asset_id,
                "repeat_index": planned.repeat_index,
                "output_path": _relative_output_path(planned.output_path, output_root),
            }
        )

    return {
        "format": "z-pet-tool-generation-manifest",
        "version": 1,
        "api_base_url": api_base_url,
        "repeat_count": repeat_count,
        "ratio": ratio,
        "resolution": resolution,
        "requested_model": model,
        "characters": characters,
    }


def render_manifest_json(manifest: dict[str, object]) -> str:
    return json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def write_manifest(manifest_path: Path, manifest: dict[str, object]) -> None:
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(render_manifest_json(manifest), encoding="utf-8")
```

- [ ] **Step 4: Add workflow orchestration function**

Append to `tools/z-pet-tool/bgremove/generate.py`:

```python
def load_inputs(prompt_file: Path, characters_dir: Path) -> tuple[list[PromptItem], list[CharacterImage]]:
    prompts = parse_prompt_markdown(prompt_file.read_text(encoding="utf-8"))
    characters = discover_character_images(characters_dir)
    return prompts, characters


def run_generation(
    *,
    api: ZPetApiClient,
    email: str,
    password: str,
    prompt_file: Path,
    characters_dir: Path,
    output_root: Path,
    character_name: str | None,
    repeat_count: int,
    ratio: str,
    resolution: str,
    model: str,
    created_by: str,
    poll_interval_seconds: float,
    poll_timeout_seconds: float,
    flat_output: bool,
    resume: bool,
) -> dict[str, object]:
    prompts, characters = load_inputs(prompt_file, characters_dir)
    characters = filter_character_images(characters, character_name)
    plan = build_generation_plan(
        characters=characters,
        prompts=prompts,
        output_root=output_root,
        repeat_count=repeat_count,
        flat_output=flat_output,
    )

    api.login(email=email, password=password)
    records: list[GenerationRecord] = []
    for character in characters:
        input_image_key = api.upload_character_image(character.image_path)
        for prompt_item in prompts:
            planned_outputs = [
                item
                for item in plan
                if item.character == character and item.prompt_name == prompt_item.name
            ]
            if resume and all(item.output_path.exists() for item in planned_outputs):
                continue
            job_ids = api.create_generation_jobs(
                prompt=prompt_item.prompt,
                input_image_key=input_image_key,
                count=repeat_count,
                ratio=ratio,
                resolution=resolution,
                model=model,
                created_by=created_by,
            )
            jobs = wait_for_jobs(
                api=api,
                job_ids=job_ids,
                poll_interval_seconds=poll_interval_seconds,
                poll_timeout_seconds=poll_timeout_seconds,
            )
            for planned_output, job in zip(planned_outputs, jobs, strict=True):
                asset = job.get("asset")
                if not isinstance(asset, dict) or not asset.get("id"):
                    raise RuntimeError(f"Job succeeded without asset: {job.get('id')}")
                asset_id = str(asset["id"])
                api.download_asset(asset_id=asset_id, output_path=planned_output.output_path)
                records.append(
                    GenerationRecord(
                        planned_output=planned_output,
                        job_id=str(job.get("id")),
                        asset_id=asset_id,
                    )
                )

    manifest = build_manifest(
        api_base_url=api.api_base_url,
        output_root=output_root,
        repeat_count=repeat_count,
        ratio=ratio,
        resolution=resolution,
        model=model,
        records=records,
    )
    write_manifest(output_root / "manifest.json", manifest)
    return manifest
```

- [ ] **Step 5: Run generation tests**

Run:

```bash
uv run pytest tests/test_generate.py -q
```

Expected: PASS.

## Task 4: Add `zpet-generate` CLI entry

**Files:**
- Create: `tools/z-pet-tool/bgremove/generate_cli.py`
- Modify: `tools/z-pet-tool/pyproject.toml`
- Test: `tools/z-pet-tool/tests/test_generate.py`

- [ ] **Step 1: Write CLI defaults test**

Append to `tools/z-pet-tool/tests/test_generate.py`:

```python
from bgremove import generate_cli


def test_generate_cli_defaults_to_deployed_api_url() -> None:
    parser = generate_cli.build_parser()
    args = parser.parse_args(["--prompt-file", "prompts.md", "--characters-dir", "refs", "--dry-run"])

    assert args.api_base_url == "http://192.168.31.8:8000"
    assert args.ratio == "3:4"
    assert args.resolution == "4K"
    assert args.model == "banana pro"
```

- [ ] **Step 2: Create CLI module**

Create `tools/z-pet-tool/bgremove/generate_cli.py`:

```python
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from bgremove import generate


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Generate raw Z-Pet PNG assets through qzq-aigc-platform HTTP API.")
    parser.add_argument("--api-base-url", default=os.environ.get("ZPET_API_BASE_URL", generate.DEFAULT_API_BASE_URL))
    parser.add_argument("--email", default=None)
    parser.add_argument("--password", default=None)
    parser.add_argument("--prompt-file", required=True)
    parser.add_argument("--characters-dir", required=True)
    parser.add_argument("--character-name", default=None)
    parser.add_argument("--output-root", default="zpet-generated-png")
    parser.add_argument("--flat-output", action="store_true")
    parser.add_argument("--repeat-count", type=int, default=generate.DEFAULT_REPEAT_COUNT)
    parser.add_argument("--ratio", default=generate.DEFAULT_RATIO)
    parser.add_argument("--resolution", default=generate.DEFAULT_RESOLUTION)
    parser.add_argument("--model", default=generate.DEFAULT_MODEL)
    parser.add_argument("--created-by", default="zpet-generate")
    parser.add_argument("--poll-interval", type=float, default=5.0)
    parser.add_argument("--poll-timeout", type=float, default=1800.0)
    parser.add_argument("--http-timeout", type=float, default=60.0)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    prompt_file = Path(args.prompt_file).expanduser().resolve()
    characters_dir = Path(args.characters_dir).expanduser().resolve()
    output_root = Path(args.output_root).expanduser().resolve()

    try:
        prompts, characters = generate.load_inputs(prompt_file, characters_dir)
        characters = generate.filter_character_images(characters, args.character_name)
        plan = generate.build_generation_plan(
            characters=characters,
            prompts=prompts,
            output_root=output_root,
            repeat_count=args.repeat_count,
            flat_output=args.flat_output,
        )
        print(f"[zpet-generate] prompts={len(prompts)} characters={len(characters)} planned_outputs={len(plan)}")
        if args.dry_run:
            for item in plan:
                print(f"[dry-run] {item.character.name} / {item.prompt_name} / {item.repeat_index:02d} -> {item.output_path}")
            return 0

        email = args.email or os.environ.get("ZPET_API_EMAIL")
        password = args.password or os.environ.get("ZPET_API_PASSWORD")
        if not email or not password:
            raise ValueError("API email/password required. Pass --email/--password or set ZPET_API_EMAIL/ZPET_API_PASSWORD.")

        api = generate.ZPetApiClient(api_base_url=args.api_base_url, timeout_seconds=args.http_timeout)
        try:
            generate.run_generation(
                api=api,
                email=email,
                password=password,
                prompt_file=prompt_file,
                characters_dir=characters_dir,
                output_root=output_root,
                character_name=args.character_name,
                repeat_count=args.repeat_count,
                ratio=args.ratio,
                resolution=args.resolution,
                model=args.model,
                created_by=args.created_by,
                poll_interval_seconds=args.poll_interval,
                poll_timeout_seconds=args.poll_timeout,
                flat_output=args.flat_output,
                resume=args.resume,
            )
        finally:
            api.close()
        print(f"[zpet-generate] done manifest={output_root / 'manifest.json'}")
        return 0
    except Exception as exc:
        print(f"[zpet-generate] error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
```

- [ ] **Step 3: Register script entry**

Modify `tools/z-pet-tool/pyproject.toml`:

```toml
[project.scripts]
bgremove = "bgremove.cli:main"
bgremove-pet-2k = "bgremove.cli:run_pet_2k_workflow"
bgremove-pet-export = "bgremove.cli:run_pet_export_workflow"
zpet-generate = "bgremove.generate_cli:main"
```

- [ ] **Step 4: Run tests**

Run:

```bash
uv run pytest tests/test_generate.py -q
```

Expected: PASS.

## Task 5: Document the generation + export workflow

**Files:**
- Modify: `tools/z-pet-tool/README.md`

- [ ] **Step 1: Add README section**

Add this section before `## 测试`:

```markdown
## Z-Pet 生图工作流

`zpet-generate` 调用已部署的 qzq-aigc-platform HTTP API 生成原始 PNG。默认 API 地址是 `http://192.168.31.8:8000`。

凭据只通过环境变量或命令行传入，不会写入 `manifest.json`：

```bash
export ZPET_API_EMAIL="<your-email-or-account>"
export ZPET_API_PASSWORD="<your-password>"
```

先 dry-run 检查计划：

```bash
uv run zpet-generate \
  --prompt-file "/path/to/prompts.md" \
  --characters-dir "/path/to/reference-jpgs" \
  --output-root "/path/to/桌宠原图" \
  --dry-run
```

执行生成：

```bash
uv run zpet-generate \
  --prompt-file "/path/to/prompts.md" \
  --characters-dir "/path/to/reference-jpgs" \
  --output-root "/path/to/桌宠原图" \
  --repeat-count 3 \
  --ratio 3:4 \
  --resolution 4K \
  --model "banana pro" \
  --resume
```

生成完成后，继续使用现有导出命令把 PNG 处理成透明 WebP：

```bash
uv run bgremove-pet-export "/path/to/桌宠原图"
```
```

- [ ] **Step 2: Run tests and README smoke command**

Run:

```bash
uv run pytest -q
uv run zpet-generate --prompt-file missing.md --characters-dir missing --dry-run
```

Expected: tests PASS; missing dry-run exits non-zero with a clear error and does not perform network calls.

## Task 6: Full verification

**Files:**
- All modified files above.

- [ ] **Step 1: Run Python tests**

Run from `tools/z-pet-tool`:

```bash
uv run pytest -q
```

Expected: all tests PASS.

- [ ] **Step 2: Run dry-run with a tiny local fixture**

Create temporary local prompt/reference files outside the repo and run:

```bash
uv run zpet-generate \
  --prompt-file "/tmp/zpet-prompts.md" \
  --characters-dir "/tmp/zpet-refs" \
  --output-root "/tmp/zpet-generated" \
  --dry-run
```

Expected: command prints planned outputs and does not ask for credentials.

- [ ] **Step 3: Optional real API smoke test**

Only run when the operator has provided runtime credentials through env vars in the shell:

```bash
ZPET_API_EMAIL="<account>" ZPET_API_PASSWORD="<password>" uv run zpet-generate \
  --prompt-file "/tmp/zpet-prompts.md" \
  --characters-dir "/tmp/zpet-refs" \
  --output-root "/tmp/zpet-generated" \
  --repeat-count 1 \
  --poll-timeout 1800
```

Expected: generated PNG appears under `/tmp/zpet-generated`, and `/tmp/zpet-generated/manifest.json` contains no password or bearer token.

- [ ] **Step 4: Inspect git diff**

Run from repository root:

```bash
git diff -- tools/z-pet-tool docs/superpowers/plans/2026-05-01-zpet-tool-api-generation.md
```

Expected: diff only touches the Python tool submodule files, README, tests, and this plan. Do not commit unless the user explicitly asks for a commit.

## Self-Review Notes

- Spec coverage: the plan covers deployed HTTP API use, credential isolation, raw PNG generation, existing WebP export reuse, tests, README, and runtime non-integration.
- Placeholder scan: no `TBD`, `TODO`, or unspecified implementation steps remain.
- Type consistency: public names are `PromptItem`, `CharacterImage`, `PlannedOutput`, `GenerationRecord`, `ZPetApiClient`, `wait_for_jobs`, `run_generation`, and `zpet-generate` consistently across tasks.
