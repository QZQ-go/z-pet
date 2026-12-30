# Pi Runtime Resources

`npm run build:pi` builds the locked Pi worker into `src-tauri/resources/pi/`.
`npm run build` also builds these resources; Tauri development builds prepare them
before starting Vite. Generated resources are ignored by Git. A fresh checkout
needs `npm ci`, including development dependencies, before building. Pi packages
are build inputs; the installed app executes their bundled code without npm or
`node_modules`.

Tauri maps this complete directory to `pi/` in its resource directory. On macOS
that is `z-pet.app/Contents/Resources/pi/`; on Windows it is `pi/` beside the
application executable. Preserve the directory as a unit:

```text
pi/
  worker.mjs
  session-worker.mjs
  runtime-manifest.json
  THIRD-PARTY-NOTICES.txt
  licenses/
```

An additional `worker.mjs.LEGAL.txt` is included whenever esbuild extracts legal
comments. The current bundle only imports Node built-ins at runtime. The build
fails on unresolved package imports, bundler warnings, unlocked versions, missing
license texts, or runtime packages absent from the reviewed inventory. Source
maps, development fixtures and external source paths are not distributed.

macOS Apple Silicon and Windows x64 applications bundle private Node 24.22.3,
as `Contents/MacOS/zpet-node` on macOS and `zpet-node.exe` beside `z-pet.exe` on
Windows. `node-runtime.lock.json` pins the official macOS arm64 tar.gz and Windows
x64 ZIP archives and their SHA-256 values; the build
CLI verifies the cached/downloaded archive before extracting only Node and its
complete LICENSE. Cache: ignored `local/cache/node-runtime/`; sidecars: ignored
`src-tauri/binaries/zpet-node-<target>` with `.exe` on Windows.
`tauri.macos.conf.json` and `tauri.windows.conf.json` register the platform
sidecar for Tauri packaging, including the existing macOS signing flow. First builds need access to nodejs.org;
subsequent builds can reuse verified archives offline. Downloads never occur in
the installed app. `TAURI_ENV_TARGET_TRIPLE` selects cross-build architecture;
supported targets are `aarch64-apple-darwin` and `x86_64-pc-windows-msvc`.
Intel/universal/unknown macOS and unsupported Windows targets are rejected before
downloading. The native build also rejects macOS targets other than aarch64.
Build preparation does not execute the downloaded binary. Intel Mac builds and acceptance are out of scope;
see [ADR 0005](../../docs/KB/decisions/0005-macos-apple-silicon-only.md).
The z-pet bundle requires macOS 14.0 or later. The bundled Node 24.22.3 binary itself requires macOS 13.5 or later.
When a build runner needs an explicit proxy, set `ZPET_NODE_DOWNLOAD_PROXY` to an
`http(s)://`, `socks5://` or `socks5h://` proxy URL without embedded credentials. The preparation script invokes
`curl` through that proxy because Node's native `fetch` does not consume the usual
proxy environment variables. The downloaded archive still passes the same size and
SHA-256 checks before entering the cache.
Node runs with its normal V8/WebAssembly support: Node fetch uses a WebAssembly
HTTP parser, so `--jitless` is unsuitable. `src-tauri/Entitlements.plist` grants
`com.apple.security.cs.allow-jit` for hardened signing. Tauri applies this file
to both the host and sidecar; review this security change before release.

The application defaults to its private runtime. Explicit `ZPET_PI_NODE` or
local `nodePath` overrides may use Node 22.19+ within major 22, or major 24.
Missing/broken packaged runtimes never fall back to Homebrew or system Node.
Linux and Windows ARM64 do not enable Pi. Direct Rust builds/tests on supported
platforms must run `npm run build:pi` first, as the Tauri CLI hook is not involved.
Windows reads optional local configuration at `%USERPROFILE%\.zpet\pi-runtime.json`;
macOS reads `~/.zpet/pi-runtime.json`. Development fallback is restricted to a debug
executable inside its Cargo output directory. Installed or relocated debug builds
cannot borrow resources or sidecars from the original checkout.

## Manifest Contract

`runtime-manifest.json` has `schemaVersion: 1`, `protocolVersion: 14`,
`sdkVersion: "1.5.2"`, `entrypoint: "worker.mjs"`, `platform: "darwin"` or `"win32"`, and
`node` contains the override compatibility range (`minVersion: "22.19.0"`,
`supportedMajors: [22, 24]`) and on supported builds `bundled: true`, exact `version`, Rust
`target`, `executable: "zpet-node"` or `"zpet-node.exe"`, official `archiveSha256` and `licenseFile`.
The native preflight requires the bundled executable to report that exact version.
Sidecar bytes are not in `files`: codesigning changes Mach-O bytes. Archive
integrity is verified at build time and executable signing belongs to the app
release pipeline. The complete Node LICENSE is in `files` and the notice index.
Unsupported platforms and offline worker-only test builds retain `bundled: false`.

`packages` lists the dependency versions that contribute bytes to the bundle,
their npm integrity, metadata, source and complete license paths.
`vendoredComponents` records upstream embedded components without pretending
their independently unspecified versions are known. `files` maps each delivered
file, except the manifest itself, to its byte count and SHA-256. `build` records
the pinned esbuild version, lockfile hash, and hashes of contributing source
files. Paths in the source hash map describe build provenance; they are never
runtime lookup paths. There are no build timestamps or machine paths, so the
same target, lockfile and input bytes produce identical output.

`worker.mjs` communicates with its host using bounded JSONL over stdin/stdout.
The protocol declares `fileTools`, `webSearch`, `assistantContext`, `petFeedback`, and `appTools` independently.
For host-owned turns, v12 added an optional `piSessionId` assigned by the host and passed to the Pi Agent;
v13 lets the `session` object add `companion: true`, the host's mark for the suite's main chat
(ZP-2026-0226). Only that mark decides whether history is compacted by capacity: the worker never
infers it from dates, titles or window origin, and an independent conversation keeps the model-window trigger.
v14 adds `desktopObservation`, an optional first-request text part for a new main-chat message.
It is projected after session persistence and compaction and dropped if the full budget is unavailable.
With the quote included, the worker waits for the terminal before forwarding the original text stream.
A valid tool proposal discards that entire response and costs one additional model decision using the
original context. Both requests count against the same turn and deadline limits. Only the independent
decision can reach Agent tool execution, private memory or session history.
A separate `touchReply: true` request requires empty tools and no session. Only a complete text response qualifies.
A request with a `session` object is served by `session-worker.mjs` instead of
`worker.mjs` (ZP-2026-0195.4): it names the Pi session directory, the bound file
once it exists, the entry the attempt branches from and the attempt identity. The
worker opens that session with Pi's `SessionManager`, writes one attempt marker
that never enters the model context, and reports every durable entry as a
`session-commit` frame before the turn's final frame. An unusable store answers
`session-unavailable` without calling the model. The general worker does not
carry the session store, so its package set and start time stay as they were.

The session worker reaches `@earendil-works/pi-coding-agent` 1.5.2 through the
narrow `pi-session-surface.mjs` re-export of two internal modules, not the
package root, which would ship the coding agent's TUI, MCP and Codemode as well.
Those internal paths are pinned by the exact SDK version and hashed in the
manifest; an SDK upgrade that moves them fails the build and the distribution
test. See [third-party/README.md](./third-party/README.md) for the delivered set
and its known advisories.

The host supplies the current suite workspace and task context; this never
comes from imported persona or file contents. The primary operations match Pi's
`read`, `write`, `edit`, `bash`, `grep`, `find`, and `ls` surface. Native owns
filesystem access, command execution, recovery copies and persistent
task records. Reads support UTF-8 files of any extension up to 4 MiB with line
pagination; writes and exact edits accept up to 256 KiB. `bash` supports an
optional working directory and a 1–600 second timeout (default 120), returns
exit status and bounded output, and enforces native execution limits.
Command execution is not sandboxed to the working directory. macOS runs Bash
without profiles under the existing private-data Seatbelt policy; cancellation
reclaims its process group, which cannot supervise deliberate detached sessions.
Windows keeps the tool name `bash` but executes Windows PowerShell 5.1 syntax
using the system executable with no profile or interactive window. Native
write/edit operations preserve backups; arbitrary shell changes do not automatically do so.

Windows PowerShell has the current user's actual filesystem and network rights,
with no OS filesystem sandbox. This boundary was explicitly accepted for the
Windows implementation. Structured
file-tool private-directory checks do not isolate arbitrary PowerShell.
The shell environment is cleared and rebuilt from necessary OS/user paths;
provider keys, proxy credentials, `NODE_OPTIONS` and `PSModulePath` are not inherited.
A fixed bootstrap receives the UTF-8 user script only after successful Job Object
assignment. Job creation or assignment failure executes no user script. Output is
UTF-8, and normal completion, timeout, cancellation or future abort closes the
kill-on-close Job and reclaims member descendants; breakaway is disabled.
WMI, services and scheduled tasks delegate work outside that process tree, so the
model contract prohibits them and all detached/background work. Read-only Windows
tasks reject shell execution and use structured read/ls/find/grep instead; a new
summary may still be created in the pet workspace using structured write.

The original `list_directory`, `search_text`, `read_text_file`,
`create_text_file`, and `update_text_file` tools remain compatible. Their
Markdown/text limit remains 24 KiB; `update_text_file` still requires a prior
read hash. All work tools share 64 calls and 66 model turns per request. Text
results are capped at 48 KiB and serialized results at 64 KiB. Tool-call JSONL
frames allow 2 MiB to accommodate 256 KiB content with worst-case JSON escaping;
other worker output frames remain at 64 KiB. Host result frames allow 64 KiB
plus 1 KiB for the protocol envelope. `suggest_pet_action` retains its separate
one-call budget.

On supported full `pet-chat` requests, the same `ls`, `grep` and `read` tools
also accept the host's `zpet-history:/` logical namespace. This is a read-only
view of the current pet's canonical effective SQLite history, not a disk path.
The bundled `zpet-guide` Skill supplies the project guide and routes history
questions to its `references/chat-history.md` reference; load the entry with
`skills_load`, then read that reference with `skills_read_reference`. Quick
input and other chat routes do not expose the view. Native enforces 20 sessions
per list, 10 search matches with 300-character excerpts, 6 messages per session
fragment, 3,000 characters / 16 KiB per result, and 8 queries / 12,000 characters
per task. Revisions invalidate old locators after history changes. Continuation
paths live inside `entries` or `matches`; message fragments use existing
`totalLines`, `nextOffset` and `truncated`. Protocol v6 and the result-envelope
whitelist stay unchanged. Raw SQLite, filesystem exports, writes, legacy file
interfaces and terminal cwd/scope are unavailable through this namespace.

`history-worker.integration.test.mjs` exercises the real worker subprocess and
Pi SDK over loopback SSE with five synthetic sessions and a bounded test host.
The Rust `assistant::history_integration_tests` test uses
`fixture-history-worker.mjs` to connect that SDK loop to the actual native Skill
registry and SQLite broker, checking source isolation and byte-identical
history/active-session state. Neither test reads user history or credentials.

On macOS, `npm run ops:chat-history-e2e -- --connection <saved service name>`
builds a unique isolated WebView profile and reuses only the saved opaque
credential reference through the normal host resolver. The production composer
asks a natural-language question against five synthetic sessions. Before removing
the profile, the runner projects temporary detailed diagnostics into a report
under `local/e2e/chat-history/`: exact `builtin/zpet-guide` load and
`references/chat-history.md` read, logical tool paths, and the synthetic history
markers present in each provider request.
Reports contain no prompts, credentials or message bodies. Failed and timed-out
runs also write a report; the detailed temporary profile is removed afterward.

On macOS Apple Silicon and Windows x64, all supported desktop AI routes (chat, titles,
images, connection probes and auth-status) execute through the bundled Node worker after
the bundled Node and worker preflight passes. Explicit `ZPET_PI_NODE` / local `nodePath`
take precedence for diagnostics. The `ZPET_AI_BACKEND` env var and the pi-runtime.json
`backend` field were removed with the ZP-2026-0129 executor retirement: legacy fields in
existing local configs are ignored, and rolling back a route means rolling back the whole
accepted app/worker version. OpenAI's official default resolves to
`openai-responses`; OpenRouter's default stays Chat, and an explicit model-level Chat
override stays Chat. All supported API formats, including openai-compatible
single-model anthropic / gemini overrides, resolve through the shared Pi transport.
Every image-capable route carries image parts through the v7 worker contract: user
messages may include bounded `parts` (up to four base64 images of 8 MiB each; the text
frame keeps its 512 KiB budget with image data elided), the worker maps them to Pi image
content, and worker diagnostics omit provider wire image payloads.
`ai_assistant_capability`
reports the actual route and Node/resource prerequisites without credentials or
network access, so the chat UI can explain unavailable file work. The worker
uses Pi `Models` with a custom provider factory for user-configured compatible
endpoints; Pi owns the wire protocol. `providerId`, `apiFormat`, preset, model id
and credential policy reach the shared resolver. No model alias, endpoint or
credential destination is retried after execution starts. Keyless
connections send no auth header even if ambient credentials are present.

Chat, title, auth-status and probe share this resolved connection. Titles and
probes always disable file, search, application and pet-action tools. Responses
uses Pi's public `openAIResponsesApi`; the adapter observes public SDK hooks to
require a terminal event/status match and a bounded `max_output_tokens`. A
missing budget (including an SDK auth heuristic), duplicate terminal or event
after terminal fails before success; no local Responses wire parser is added.
Executable Responses catalog metadata additionally requires an exact catalog
endpoint match, so a proxy does not inherit official compatibility policy just
because its model id matches.

Pi AI and Agent Core are pinned to 1.5.2. The stream adapter reads tool
declarations from Pi's transcript system messages with `getCurrentTools` and
appends a request-local `toolsRemoved` delta when budgets expire. Persona and
history remain intact, and unspent tool groups remain available until their own
budget or the 66-turn limit is reached. Pi's schema validator now uses
`@earendil-works/pi-schema` and can coerce JSON tool arguments. The adapter also
compares parsed arguments with the original streamed JSON, and every tool keeps
its strict `prepareArguments` and host validation before execution. Pi 1.5.1
omits `tools` when a tool-history request has no available tools. Older
OpenAI-compatible gateways that reject that shape can opt into
`requiresToolsWithToolHistory` in model metadata. `finishTurn` replaces the
removed `shouldStopAfterTurn` callback; error and aborted responses remain hard
exits. SDK support for other providers or the separate durable harness does not
expand this worker's accepted routes.

No file-tool debug switch is required. Development-only pet-action suggestions
remain independently gated with `--pi-pet-feedback`. A 120-second active-time
budget bounds model/worker work; waiting for the native tool broker pauses the
worker clock. If the task needs the user to decide its scope, the agent ends the turn with a normal reply. The user’s next message starts a new turn. EOF, window
closure and cancellation still terminate the worker. A prepared native operation starts the execution lifecycle.

## Application Tools

When the host enables `appTools` (pet-chat chat window only), the worker exposes
Eighteen application tools owned by `app-tools.mjs` (read-only, auto-safe, or
host-owned background jobs):
`app_list_capabilities`, `app_explain_workflow`, `suite_list`,
`ai_connection_list`, `inbox_status`, `suite_package_select`,
`suite_package_inspect`, `suite_package_preview_install`,
`suite_package_install`, `suite_activate`, `skills_list`,
`skills_load`, `skills_read_reference`, `skills_set_external_discovery`, `pet_hatch_start`,
`pet_hatch_status`, `pet_hatch_cancel`, and `pet_hatch_prepare_install`.
Read-only tools execute in the Rust host; side-effect tools route through the
host's own job/operation records. An explicit install request with a known package path or inbox request ID goes
straight to the app-owned install job. Optional inspection can stage a path in
the inbox. If the source is missing, the host opens a system file picker by
default, or a directory picker when requested. Canceling ends selection with
`user-declined`. Ask in ordinary chat if the requested task leaves installation
unclear. The install job returns `committed` only after the new suite is written,
`pending` with its operation ID while in progress, or `failed` with a reason. Host results are validated
against a strict per-tool schema before reaching the model, so a malformed host
reply cannot be presented as success. The worker shares the 64-call work budget; these tools
never carry credentials, absolute private paths, or raw package bytes.

`skills_load({skillId})` reads the entry for a known ID from the current
chat's Skill directory. Call `skills_list` when the directory omits an ID
or when investigating a source. The entry page is at most 48 KiB of
UTF-8 text and the serialized result is at most 64 KiB. Continue with
`offset: nextOffset` and `expectedFingerprint: fingerprint`. The cursor is
the byte position in the entry body after removing frontmatter. If a
continuation returns `skill-changed`, discard the old pages and retry page
one once. End the read for this turn if the retry fails or the entry changes
again. An entry over 256 KiB returns `skill-too-large` with both sizes.

`skills_read_reference({skillId, path, offset?, limit?, expectedHash?, expectedFingerprint?})` is a
read-only host operation for one Markdown/text file under the selected visible,
ready Skill's `references/` directory. The path is not a generic file path and
stays within that directory. Reads are bounded by line count and 16 KiB per page.
Pass the guide fingerprint as `expectedFingerprint` to pin its version. An
offset continuation or chapter jump requires the prior page's `hash` as
`expectedHash`. A changed resource fails closed. The result carries the
canonical Skill ID, relative reference path, resource hash, bounded content and
`nextOffset`/`truncated` metadata.

## Public Web Search

Eligible companion requests enable `web_search` alongside file tools. Title-only
requests never enable it. `web-tools.mjs` owns the worker schema; the Rust host
owns HTTP, cancellation and operation records. The fixed endpoint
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

The keyless catalog contract is implemented by `model-catalog-worker.mjs`. It
accepts one bounded `catalog-list` JSONL request (protocol 7), emits a `ready`
handshake, then returns one `operation-result` page with a revision-bound cursor
and non-secret binding summary. The build reads Pi's full provider registry only during catalog
generation; the packaged command consumes `model-catalog-data.json`, so the
chat worker does not carry the `providers/all` factory bundle. It remains a
separate narrow command while the chat worker uses protocol 8.

`auth-status-worker.mjs` and `probe-worker.mjs` use the same single-request
protocol 7 envelope. The host checks ready, request/operation identity, one
terminal frame, EOF and exit code, and bounds startup, execution and stderr
draining. Auth-status calls Pi `checkAuth()` with a temporary connection-scoped
store only for the selected Pi route; its public result is `configured`,
`missing` or `unavailable`, never a network-availability claim. Probe sends one
fixed prompt with no tools. The default output budget is 16 tokens. Pi uses
a 256-token budget for Chat Completions when the built-in catalog exactly
matches the service preset, provider, model and API root and marks the model
as reasoning-capable. The worker and UI disclosure share
`src/ai/ai-connection-probe-budget.json`. Every probe uses provider-default
reasoning and requires visible assistant text. Responses checks the terminal
`completed` status or `incomplete` with `max_output_tokens`. Its status and text
requirements also apply to reasoning-capable models.

In a Rust debug build with detailed logging enabled, operation workers receive
`ZPET_CHAT_DIAGNOSTICS=detailed` from the host and write bounded, redacted stderr
to the same private request journal as chat. Evidence includes
`operation.request`, SDK request/HTTP error details, reasoning policy, terminal
status/visible-text presence and completion/failure. stdout remains business
JSONL only; credentials are registered for redaction before SDK work, and SDK
console output stays behind that boundary. Release cannot enable detailed
capture; ordinary diagnostic exports retain only low-sensitivity summaries.
See [local diagnostics](../../docs/architecture/local-diagnostics.done.md).
These implementation contracts do not replace per-provider live evidence or
per-platform installed-package acceptance before default switching/retirement.

See [third-party/README.md](./third-party/README.md) for license scope and gaps.

## Upstream maintenance check (ZP-2026-0129 P4)

`upstream-check.mjs` compares a captured, fixed upstream snapshot with the
checked-in `upstream-lock.json`. It is deliberately offline: the input is a
reviewed JSON capture, and no provider/model key or network request is used.
The report includes version, catalog, API, endpoint, artifact and license
differences. Candidate PR creation is disabled until CI write permission is
configured; the report prints the manual command instead.

The capture uses schema version `1` and keeps the comparison domains explicit:
`versions`, `catalog` (`providers` / `models`), `apis`, `endpoints`,
`artifacts` (`packages` / `files` / `nodeTargets`) and `licenses`.
Collections should carry a stable `id`, `name`, `path`, `file` or `target`
field so additions and removals are attributable.

```bash
npm run ops:pi-upstream-check -- \
  --input /path/to/fixed-candidate.json \
  --report /tmp/pi-upstream-report.json \
  --update-lock
```

`--update-lock` writes only after the snapshot validates, using a temporary
file and atomic rename. Parse, schema, or credential-field failures leave the
previous lock unchanged. Identical snapshots do not rewrite the lock and are
reported as `no-change`, so a weekly check does not create a duplicate PR.
Use `--format markdown` for a human review report; JSON is deterministic and
suited to CI artifacts.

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

On Windows, the executable also supports `--check-pi-runtime`, resolving `pi/`
and `zpet-node.exe` beside itself and starting the real worker with no visible
console. Run it against copied application resources outside the Cargo output
directory to exercise installed-path resolution; this does not require a system
Node installation or grant tools permission. The macOS `--app` verification
script above is not a Windows installer verification command.

### Windows installed-package acceptance

Two Windows-only entry points cover the installed bundle. Both use the isolated CI
identity (`z-pet-ci` / `com.qzq.zpet.ci`), install and uninstall inside a sandbox,
and assert that the production identity was not written.

```powershell
# Installer, bundled runtime, worker handshake and single-instance checks.
node ops/pi/check-installed-runtime-windows.mjs --bundle-dir src-tauri/target/release/bundle/nsis

# Live provider acceptance inside the installed bundle: one real connection probe,
# one real chat turn and one automatic title through the production settings panel
# and the production chat window.
node ops/run-pi-live-webview-e2e.mjs --emit-config local/e2e/pi-live-webview/tauri.live.conf.json
npm run tauri:build -- --bundles nsis --ci --config local/e2e/pi-live-webview/tauri.live.conf.json
Get-Content key.txt -Raw | node ops/run-pi-live-webview-e2e.mjs --bundle-dir src-tauri/target/release/bundle/nsis --model <go-model>
```

The live acceptance generates its own build config: the CI identity plus the
`core:path:allow-resolve-directory` and `store:*` grants that the production
settings panel needs in `main` and `pet-chat`. The provider key is read from stdin
and written only to the isolated `~/.zpet/credentials.json`; it never enters the
process environment, argv, logs or reports. `pi-live-*` actions are refused in
release builds unless `ZPET_PI_LIVE_ACCEPTANCE=1` and the CI acceptance identity
are both present, and the production identity always refuses. A release bundle
cannot expose wire-level detail (content capture is disabled by design), so the
runner verifies the low-sensitivity native request lifecycle and the
connection-probe summary instead. The October 21 test of the OpenCode Go default
`kimi-k3` used the earlier 16-token budget and exhausted it on reasoning.
[Windows x64 live acceptance report](../../docs/material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md).

### macOS built-bundle acceptance

The same live entry point accepts `--exe` on macOS Apple Silicon, so a built `.app`
can run the identical three real requests without an installer:

```bash
# Bundled runtime, worker handshake and damaged / missing-resource boundaries.
node ops/pi/check-installed-runtime.mjs --app src-tauri/target/debug/bundle/macos/z-pet.app \
  --unsupported-node /usr/local/bin/node

# Live provider acceptance inside the built .app (acceptance identity + grants).
node ops/run-pi-live-webview-e2e.mjs --emit-config local/e2e/pi-live-webview/tauri.live.conf.json
npm run tauri:build -- --bundles app --config local/e2e/pi-live-webview/tauri.live.conf.json
node ops/run-pi-live-webview-e2e.mjs --exe src-tauri/target/release/bundle/macos/z-pet-ci.app/Contents/MacOS/z-pet-ci \
  --key-file key.txt --model <go-model>
```

On macOS the runner resolves packaged Pi resources from `Contents/Resources/pi`
(`resolvePiArtifactDirectory`) and additionally snapshots the real
`~/Library/Application Support/<identity>` directories before and after the run:
`storage:production-identity-unmodified` fails if the acceptance wrote into
production user data, which the isolated `$HOME` alone cannot prove. The app must
carry the isolated acceptance identity (`com.qzq.zpet.ci`); the production identity
is refused by both the app and the runner. The bundle is produced before Tauri
reaches its updater-signing step, so a missing `TAURI_SIGNING_PRIVATE_KEY` only
fails that later step. See the [macOS post-retirement acceptance report](../../docs/material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md).

Windows implementation and acceptance are tracked in
[ZP-2026-0061](../../docs/tasks/done/ZP-2026-0061-windows-pi-assistant.md).
Three real SDK / loopback / native-broker integration tests passed. A real WebView
session on the default auto route with OpenCode Go `deepseek-flash` completed all
eight tools in nine operations, including a Chinese filename with spaces,
write/read/edit with a backup, ls/find/grep, a PowerShell rename/read and Exa source
URLs. Existing macOS release review and older task acceptance remain separate.
