# Pi Runtime Resources

`npm run build:pi` builds the locked Pi worker into `src-tauri/resources/pi/`.
`npm run build` also builds these resources; Tauri development builds prepare them
before starting Vite. Generated resources are ignored by Git. A fresh checkout
needs `npm ci`, including development dependencies, before building. Pi packages
are build inputs; the installed app executes their bundled code without npm or
`node_modules`.

Tauri maps this complete directory to `pi/` in its resource directory. On macOS
that is `z-pet.app/Contents/Resources/pi/`. Preserve the directory as a unit:

```text
pi/
  worker.mjs
  runtime-manifest.json
  THIRD-PARTY-NOTICES.txt
  licenses/
```

An additional `worker.mjs.LEGAL.txt` is included whenever esbuild extracts legal
comments. The current bundle only imports Node built-ins at runtime. The build
fails on unresolved package imports, bundler warnings, unlocked versions, missing
license texts, or runtime packages absent from the reviewed inventory. Source
maps, development fixtures and external source paths are not distributed.

macOS applications support only Apple Silicon and bundle a private Node 24.21.0
as `Contents/MacOS/zpet-node`.
`node-runtime.lock.json` pins the official arm64 archive and SHA-256; the build
CLI verifies the cached/downloaded archive before extracting only Node and its
complete LICENSE. Cache: ignored `local/cache/node-runtime/`; sidecars: ignored
`src-tauri/binaries/zpet-node-<target>`. `tauri.macos.conf.json` registers the
sidecar for Tauri packaging/signing. First builds need access to nodejs.org;
subsequent builds can reuse verified archives offline. Downloads never occur in
the installed app. `TAURI_ENV_TARGET_TRIPLE` selects cross-build architecture;
Intel/universal/unknown macOS targets are rejected before downloading. The native
build also rejects macOS targets other than aarch64. Build preparation does not
execute the downloaded binary. Intel builds and acceptance are out of scope;
see [ADR 0005](../../docs/KB/decisions/0005-macos-apple-silicon-only.md).
Official Node 24.21.0 requires macOS 13.5; the macOS bundle declares this floor.
Node runs with its normal V8/WebAssembly support: Node fetch uses a WebAssembly
HTTP parser, so `--jitless` is unsuitable. `src-tauri/Entitlements.plist` grants
`com.apple.security.cs.allow-jit` for hardened signing. Tauri applies this file
to both the host and sidecar; review this security change before release.

The application defaults to its private runtime. Explicit `ZPET_PI_NODE` or
local `nodePath` overrides may use Node 22.19+ within major 22, or major 24.
Missing/broken packaged runtimes never fall back to Homebrew or system Node.
Non-macOS builds do not bundle Node and do not enable Pi. Direct Rust builds/tests
on macOS must run `npm run build:pi` first, as the Tauri CLI hook is not involved.

## Manifest Contract

`runtime-manifest.json` has `schemaVersion: 1`, `protocolVersion: 5`,
`sdkVersion: "0.85.1"`, `entrypoint: "worker.mjs"`, `platform: "darwin"`, and
`node` contains the override compatibility range (`minVersion: "22.19.0"`,
`supportedMajors: [22, 24]`) and on macOS `bundled: true`, exact `version`, Rust
`target`, `executable: "zpet-node"`, official `archiveSha256` and `licenseFile`.
The native preflight requires the bundled executable to report that exact version.
Sidecar bytes are not in `files`: codesigning changes Mach-O bytes. Archive
integrity is verified at build time and executable signing belongs to the app
release pipeline. The complete Node LICENSE is in `files` and the notice index.
Non-macOS and offline worker-only test builds retain `bundled: false`.

`packages` lists the dependency versions that contribute bytes to the bundle,
their npm integrity, metadata, source and complete license paths.
`vendoredComponents` records upstream embedded components without pretending
their independently unspecified versions are known. `files` maps each delivered
file, except the manifest itself, to its byte count and SHA-256. `build` records
the pinned esbuild version, lockfile hash, and hashes of contributing source
files. Paths in the source hash map describe build provenance; they are never
runtime lookup paths. There are no build timestamps or machine paths, so the
same lockfile and input bytes produce identical output.

`worker.mjs` communicates with its host using bounded JSONL over stdin/stdout.
Protocol v5 declares `fileTools`, `webSearch`, `assistantContext`, and `petFeedback` independently.
The host supplies the current suite workspace and permission context; this never
comes from imported persona or file contents. The primary operations match Pi's
`read`, `write`, `edit`, `bash`, `grep`, `find`, and `ls` surface. Native owns
approvals, filesystem access, command execution, recovery copies and persistent
task records. Reads support UTF-8 files of any extension up to 4 MiB with line
pagination; writes and exact edits accept up to 256 KiB. `bash` supports an
optional working directory and a 1–600 second timeout (default 120), returns
exit status and bounded output, and uses native execution authorization.
Command execution is not sandboxed to the working directory. Foreground shell
work must stay in its process group: cancellation reclaims that group, but does
not supervise programs that deliberately create a detached session. The model
contract prohibits detached/background services. Native write/edit
operations preserve backups; arbitrary shell changes do not automatically do so.

The original `list_directory`, `search_text`, `read_text_file`,
`create_text_file`, and `update_text_file` tools remain compatible. Their
Markdown/text limit remains 24 KiB; `update_text_file` still requires a prior
read hash. All work tools share 64 calls and 66 model turns per request. Text
results are capped at 48 KiB and serialized results at 64 KiB. Tool-call JSONL
frames allow 2 MiB to accommodate 256 KiB content with worst-case JSON escaping;
other worker output frames remain at 64 KiB. Host result frames allow 64 KiB
plus 1 KiB for the protocol envelope. `suggest_pet_action` retains its separate
one-call budget.

On macOS, eligible desktop chat automatically uses Pi for configured OpenAI
Chat Completions connections after the bundled Node and worker preflight passes.
Explicit `ZPET_PI_NODE` / local `nodePath` take precedence for diagnostics. Explicit
`backend: "native"` or `ZPET_AI_BACKEND=native` remains a rollback. Other
formats and image requests use existing chat routes. `ai_assistant_capability`
reports the actual route and Node/resource prerequisites without credentials or
network access, so the chat UI can explain unavailable file work. The worker
uses Pi `Models` with a custom provider factory for user-configured compatible
endpoints; Pi owns the wire protocol. Keyless connections send no auth header.

No file-tool debug switch is required. Development-only pet-action suggestions
remain independently gated with `--pi-pet-feedback`. A 120-second active-time
budget bounds model/worker work; waiting for the native tool broker pauses the
worker clock, and native approval waits consume no model deadline. EOF, window
closure and cancellation still terminate the worker. Approval does not start
an execution lifecycle; only a prepared native operation does.

## Public Web Search

Eligible companion requests enable `web_search` alongside file tools. Title-only
requests never enable it. `web-tools.mjs` owns the worker schema; the Rust host
owns task approval, HTTP, cancellation and operation records. The fixed endpoint
is Exa's anonymous hosted MCP service (`https://mcp.exa.ai/mcp`), with no search key,
login, MCP process or new runtime dependency. Only the query and bounded search
parameters are sent; model credentials and conversation messages are not attached.

Search shares the 64-work-call budget and also has an eight-search budget. Queries
are at most 1024 UTF-8 bytes, results at most five sources, HTTP bodies 256 KiB,
excerpts 24 KiB and serialized results 64 KiB. HTTP has a 25-second timeout and
redirects are disabled. The host accepts JSON or SSE and treats protocol errors
and rate limits as failures. Returned excerpts are untrusted data; the model must
cite actual source URLs and distinguish retrieval time from publication time.
No generic URL fetch, signed-in browsing, silent provider fallback or search key
settings are included. Exa anonymous usage is rate-limited and depends on network
availability. See [research](../../docs/material/reports/web-search-open-source-research-2026-09-19.md).

## Verification

```bash
npx vitest run ops/pi/build-runtime.test.mjs
```

The test builds into a temporary directory outside the checkout, runs the actual
worker and Pi/OpenAI SDK with a deterministic fetch fixture, checks chat and tool
round trips, verifies artifact hashes and licenses, and checks reproducibility.
The child receives an empty `NODE_PATH` and `NODE_OPTIONS` and a temporary HOME.
Only the user-selected Node executable is inherited; no provider credentials or
network requests are needed. Run Vitest with each supported Node version when
validating a release. Cold-start and peak RSS values are printed for the fixture
process; they are measurements, not network latency or model benchmarks.

See [third-party/README.md](./third-party/README.md) for license scope and gaps.

After building a macOS application, check the actual executable and copied
resources outside the checkout:

```bash
node ops/pi/check-installed-runtime.mjs --app /absolute/path/z-pet.app
```

The default check uses the bundled runtime with an isolated HOME and minimal
PATH, plus a poisoned PATH and NODE_OPTIONS to detect accidental system usage.
Optional `--node` arguments exercise explicit overrides; `--unsupported-node`
checks override version rejection. It validates every resource hash and covers
configuration, missing/corrupt sidecars, wrong architecture, exact-version
mismatch, corrupt/missing workers and prohibited checkout fallbacks, then removes
its temporary app copy. It invokes the installed
`--check-pi-runtime` command, which starts and reaps the real worker without
credentials, network calls, or tool permissions.
It also ad-hoc signs the temporary Node with hardened runtime and the configured
app entitlements, then verifies a worker handshake and real loopback HTTP fetch,
catching signing and WebAssembly regressions without
using distribution credentials or claiming notarization.
