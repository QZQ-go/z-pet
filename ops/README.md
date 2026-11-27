# Ops Scripts

`ops/` contains local maintenance and verification helpers for this package.

## macOS Native Unicode Input E2E (ZP-2026-0023.1)

Run the isolated real-window chat input smoke with:

```bash
npm run ops:desktop-input-e2e
```

The runner builds a unique debug app, uses a loopback provider, opens the real `pet-chat` window, and delegates focus, paste, AX readback, and send-button activation to the stable Swift helper at `ops/macos-native-input-helper.swift`. The five synthetic cases cover ASCII, Chinese, mixed text, Chinese punctuation, and emoji/non-BMP characters. Reports contain hashes, scalar counts, target PID/helper identity, fixture request facts, and cleanup status; they never contain the clipboard or message body.

Use `-- --help`, `-- --dry-run`, `-- --repeat 5`, or `-- --timeout 30000` for local diagnostics. macOS Accessibility permission must be granted to the compiled helper identity. The runner takes a global input lock and refuses concurrent runs. A clipboard change made by another process is reported as interference and is not overwritten. `typeText` / IME / marked-text input remains outside this task's pass criteria.

Use `npm run ops:desktop-input-e2e -- --request-permissions` to explicitly request the macOS permission prompt for the stable helper; approve it in System Settings. `--check-permissions` reads the current grants without prompting. Both modes exit before building or launching the app and before clipboard or input operations; a pending grant exits non-zero and does not count as an E2E pass.

## AI Release E2E Gate (ZP-2026-0093)

The release gate uses a loopback-only provider fixture (dynamic port on 127.0.0.1, synthetic keys, no billing) and a unique identifier / isolated HOME for every run. On macOS Apple Silicon it builds and copies a debug .app into a canonical temporary path and disables background throttling only in the isolated harness overlay; on Windows x64 it stages the debug executable with its private Node and Pi resources outside the Cargo checkout. The isolated Windows profile prepares only the user-level Local and Roaming roots, leaving app-specific initialization to the application. Before UI actions it checks every manifest file, Node version, and the real Pi worker ready handshake; system Node and runtime overrides cannot satisfy this gate.

The complete run executes fresh, four model-pool lifecycle actions, configure, restart, cross-window, backup, connection-entry, the five persistence fault-injection actions, and cleanup. Run:

~~~bash
npm run ops:ai-release-e2e
~~~

The fault group (`fault-seed`, `fault-load-timeout`, `fault-settings-read-denied`, `fault-settings-write-denied`, `fault-restart-consistent`) covers ZP-2026-0084 on the isolated profile. Read and write failures are **real** filesystem faults: `ops/e2e-ai-fault-injection.mjs` changes the canonical `<AppLocalData>/ai-settings.json` to `chmod 000` / `0400` on POSIX, or `icacls /deny` / `attrib +R` on Windows, and then self-checks that the same user can no longer read or write it. An injection that cannot be verified (for example when running as root) fails the gate instead of silently passing, and every injection is cleared and re-verified after its action. Load timeouts cannot be produced by permissions (POSIX makes the read fail immediately, not slowly), so that one case is injected at the canonical-store seam of the acceptance view (`src/bootstrap/e2e-ai-persistence-fault.ts`): the production store factory still runs for real, only the first attempt's resolution is delayed or held. Assertions cover degraded → retry (through the real console retry button) → late arrival that must not republish over an already-ready instance → a second `pet-chat` window that recovers from a late result without retrying → read permission denial that keeps failing after retry → a save whose `flush()` must reject with a native IO error while the draft stays in memory and the file stays unchanged → a cold restart that reads back the same configurationId / credentialRef / model. Credential-file (`~/.zpet/credentials.json`) permission faults are deliberately not injected: the Rust layer re-applies 0700 / 0600 before reading or writing, so a chmod-based denial would be healed by the application itself and would not be evidence.

Any missing or failed check, malformed result, bad exit, or incomplete secret scan exits non-zero. Sanitized reports under local/e2e/ai-release-e2e/<timestamp>/ include the commit / dirty state, SDK / Node / protocol versions, artifact hashes, action results, scan coverage and exclusions. A filtered run such as --action fresh,configure,restart uses a new isolated profile, must include its own prerequisites, and can only report partial-pass. It never replaces a complete gate. All isolated files, including Windows WebView Local Storage / IndexedDB, stdout and reports are scanned for both current and rotated synthetic tokens; file scans include UTF-8 and UTF-16LE encodings. Only the exact credential-store file is excluded. Unreadable files and unexpected symlinks fail scan completeness. The Windows Content.IE5 compatibility junction is accepted only when its canonical target is the real IE directory in the same isolated profile; that target is scanned normally. WebView shutdown locks receive at most five seconds of retries; persistent errors still fail the gate.

The runner supports both platforms, but support is not evidence that either has passed at the current revision. Current receipts remain in [ZP-2026-0093](../docs/tasks/doing/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md); release requirements are in the [release checklist](../docs/ops/release-checklist.md). Debug package execution does not prove installer, signing or updater behavior.

The fixture itself is `ops/ai-loopback-provider-fixture.mjs` (scenario is the first URL path segment, e.g. `http://127.0.0.1:<port>/guarded/v1`); it covers minimal/streaming responses, first-chunk-then-fail SSE, 401/402/403/429/5xx, `/models` variations, model-not-found, out-of-plan models, balance errors, hangs, and bad JSON. The DNS-failure scenario uses the RFC 6761 reserved `.invalid` TLD, which is guaranteed never to resolve. Observations are redacted (method, path, status, Authorization presence, model id) and never contain secrets or chat bodies. `node ops/ai-loopback-provider-fixture.mjs --self-check` verifies it standalone.

The earlier persistence gate remains available:

```bash
npm run ops:ai-persistence-e2e   # save → cold-restart read-back (ZP-2026-0084)
```

## Lore Zpet Builder

Build a ready-to-import `.zpet` package that carries a user-authored plain-text character knowledge skill (lore). This is the playtest on-ramp for the suite knowledge skill MVP (ZP-2026-0074): the imported pet uses built-in system assets, and the console import review shows the lore source / spoiler level / body length before enabling it.

```bash
npm run ops:build-lore-zpet -- lore.txt --name 流萤 --source 作者手记 --spoiler safe
npm run ops:build-lore-zpet -- lore.txt --persona-name 小火花 --out /tmp/lore.zpet
```

The lore file is plain text: use `# 标题` or blank lines to separate topics so the runtime recall can slice it into excerpts. The script validates the body against the same minimal rules as the app (50,000 char budget, control-character stripping) and refuses overlong input instead of truncating. `ops/build-lore-zpet.test.mjs` cross-checks the produced archive against the real app parser and bundle importer.

## Online Zpet Install (ZP-2026-0153)

Install `.zpet`, `.zip`, or a package directory into a **running** instance. This is the default channel whenever the app is up: the app validates, installs and commits the suite through its own install job, and the console refreshes without a restart.

```bash
# discover the running instance (verified by identifier / instance id, never by process name)
npm run ops:install-zpet -- instances --json

# publish the package to that instance and wait for a terminal status
npm run ops:install-zpet -- install "<package>" --instance <instance-id> --wait --json

# read one accepted job (still answers after the caller disconnects)
npm run ops:install-zpet -- status <operation-id> --instance <instance-id> --json
```

Do not stop or kill the app just to import a suite. This client only publishes an immutable payload plus a ready marker into the target instance's drop directory and may ask it to wake; jobs, canonical state, asset indexes and success receipts stay app-written. `pending` is not a failure, and a retry must reuse its `--operation-id`. Installation never switches the active suite.

Use the offline importer below only when no instance can run: restoring onto a stopped machine before first launch, seeding an isolated dev or E2E profile, or repairing a profile whose app cannot start.

## Headless Zpet Import (ZP-2026-0148)

Install `.zpet` suites into a **stopped** instance's user data root (`<profile>/data`, ZP-2026-0181) without the native file dialog: suite restore, cross-machine moves, and seeding an isolated dev or E2E instance. Run `npm run ops:profile-paths` to print the resolved locations for the current environment (`ZPET_PROFILE_HOME` honoured); isolated identifiers keep their profile under `<application support>/<identifier>/profile`.

```bash
# preflight only (default): package facts, persona/lore summary, importability
npm run ops:import-zpet -- --data-root "<profile>/data" local/zpet-restore-1.1.2/*.zpet

# write: backup suite-library/ + assets/installed-assets.json first, then install
npm run ops:import-zpet -- --data-root "<profile>/data" --apply local/zpet-restore-1.1.2/*.zpet
```

This is an ops channel, not a product one: the console import and the in-app assistant inbox stay the only user-facing entry points. It refuses to run while a z-pet process is detected (`--force` overrides), refuses paths marked `do-not-import` unless `--allow-archived-content` is given, and never switches the active suite or touches AI settings, credentials, or chat data.

Validation, reference rewriting, and the suite commit all reuse the app modules (`parsePetSuitePackageArchive` → `importPetSuitePackageBundleWithResult` → `createPetPreferencesSaveCandidate` / `sanitizePetPreferences` → `PreferencesRepositoryEngine.commit` with kind `suite-import`), so packages cannot bypass package validation. Assets land through `ops/zpet-fs-asset-store-driver.mjs`, which mirrors the Rust asset-store boundaries (index revision CAS, atomic writes, private directory, path and mime rules, symlink refusal). `ops/load-zpet-import-api.mjs` bundles that module graph for Node through esbuild.

Package instance ids and operation ids derive from the package content sha256, so re-running the same package replaces the same `user:imported/<instance-id>/<asset-id>` assets and reports `already-imported` instead of appending a second suite; use `--operation-id`/`--instance-id` when a duplicate copy is intended. A failed run rolls back the assets it just installed and leaves canonical untouched (assets already owned by an earlier commit are kept), and no `state/imports/` journal is written — a crash can only leave orphan files, which nothing collects.

## App Icon Builder

Rebuild the packaging input for the application icon from its traced artwork source:

```bash
npm run ops:build-app-icon            # writes src-tauri/icons/app-icon-1024.png
npm run ops:build-app-icon -- --check # verifies the committed PNG, writes nothing
```

The script is plain Node (no SVG renderer dependency): it parses the even-odd path out of `src-tauri/icons/app-icon-source.svg`, rasterizes it with 16 sub-scanlines per row, and composites the traced line art onto the white plate. The plate follows the macOS icon grid (824 of 1024, 100px on each side) with a superellipse corner fitted to system icons, because a full-bleed plate renders about 24% larger than its Dock neighbours. `ops/build-app-icon.test.mjs` pins the grid, the three normalized corner metrics and a pixel-for-pixel rebuild of the decoded image (the IDAT deflate stream varies with the runtime zlib implementation, so the rebuild is not compared as file bytes); the parameters, acceptance table and the platform regeneration steps live in [docs/design/app-icon.md](../docs/design/app-icon.md).

## Gitea Platform Runners

The repository-level macOS and Windows runner deployment templates live in `ops/gitea-runner/`. They provide native Tauri compile checks for pull requests without exposing signing or deployment credentials. See `ops/gitea-runner/README.md` before installing, upgrading, or troubleshooting either host.

## Dev Pet Launcher

Use this helper to launch the desktop pet dev instance with an explicit, mutually exclusive renderer mode instead of hand-assembled env vars. It refuses to start when port 1420 is already listening (another branch's instance or an orphaned vite process). The launcher invokes the local Tauri CLI directly instead of adding an npm shell wrapper, so Ctrl+C and terminal close propagate through the Tauri/Cargo process tree without leaving a debug pet behind.

```bash
npm run dev:pet              # webview renderer (default)
npm run dev:pet:dcomp        # dcomp companion diagnostic window (host stays visible)
npm run dev:pet:dcomp:solid  # dcomp solid-color visibility smoke
npm run dev:pet:dcomp:flip   # dcomp 3d flip smoke
```

Use `node ops/launch-dev-pet.mjs <mode> --dry-run` to print the resolved env without launching. Current mode semantics and host visibility boundaries are documented in `docs/architecture/host-shell-windowing.done.md`; the deferred DComp roadmap preserves historical experiments.

The documented `npm run tauri dev` entry also performs a 1420 preflight before invoking the Tauri CLI. This matters because Tauri starts `beforeDevCommand` and Cargo concurrently; a Vite port error by itself can otherwise still leave `target/debug/z-pet` running.

## Visible Pet Performance Measurement

Use this helper when collecting Windows visible-pet performance evidence. The historical WebView optimization route is archived in `docs/development/done/2026-06-25-windows-visible-pet-performance-roadmap.md`; copy only concise observations into the relevant active, deferred, or done development record.

```bash
npm run ops:measure-visible-pet-performance -- --scenario idle --duration-seconds 30 --sample-interval-seconds 1 --pet-scale 1 --mode dev
```

Supported scenarios:

- `idle`
- `action`
- `context-menu`
- `resize`
- `settings`

The script writes Markdown reports under `local/performance/visible-pet/` by default. `local/` is gitignored; keep raw machine samples there and copy only concise observations into the roadmap or relevant architecture docs.

Use `--runtime-commit` and `--window-size` when measuring a runtime launched from another checkout or worktree. The report keeps the script checkout commit and measured runtime commit separate, which is useful for before / after comparisons.

Use `--repeat-runs 3 --repeat-gap-seconds 5` when the machine is noisy. On Windows, the report includes a repeated-run table and aggregate mean / median / p95 / max values for the z-pet WebView2 process tree.

On Windows, the helper samples `\GPU Engine(*)\Utilization Percentage` with `Get-Counter` and records a process snapshot for `z-pet`, `msedgewebview2`, and `dwm`. The report separates `msedgewebview2` rows that belong to the `z-pet` process tree from other WebView2 instances on the machine, adds median / p95 sample summaries for the z-pet process tree, and still shows the broader related-process table for interference checks.

For the unified performance-monitor entrypoint, use `npm run ops:perf-monitor -- doctor`. The internal module at `tools/z-pet-perf-monitor/` wraps this GPU sampler and adds DComp `frameStatistics` capture through CDP; it is currently an in-repo module, not a git submodule. A `memory-windows` sampler is registered as planned for future complex-animation monitoring.

On macOS, the helper writes the required `powermetrics` commands into the report by default. Add `--run-powermetrics` when an interactive sudo prompt is acceptable:

```bash
npm run ops:measure-visible-pet-performance -- --scenario idle --run-powermetrics
```

Use `--dry-run` to generate the report skeleton without collecting counters.

## macOS Idle Profile Matrix

Use this helper when comparing the macOS WebView idle profile variants. It starts the dev desktop pet once per case, waits for the matching z-pet and WebKit processes, samples CPU with `top`, drops the first warmup sample, writes one report per case, then stops the launched process tree.

```bash
npm run ops:run-mac-idle-profile-matrix
```

Default cases:

- `default-60fps`
- `low-power-30fps`
- `low-power-24fps`

Preview the plan without launching Tauri:

```bash
npm run ops:run-mac-idle-profile-matrix -- --dry-run
```

Use `--case-id`, `--duration-seconds`, `--sample-interval-seconds`, and `--startup-settle-seconds` for shorter local smoke runs:

```bash
npm run ops:run-mac-idle-profile-matrix -- --case-id low-power-30fps --duration-seconds 12
```

The runner writes reports under `local/performance/visible-pet/mac-idle-profile-matrix/` by default. Keep the pet visible and avoid switching screens during sampling; macOS may pause or reduce WebKit work when the desktop pet is not visible. This helper uses non-sudo `top` CPU sampling only. Use the visible-pet performance helper with `--run-powermetrics` separately when GPU power, wakeups, or task GPU time are needed.

For energy comparisons, prefer the opt-in powermetrics path:

```bash
npm run ops:run-mac-idle-profile-matrix -- --run-powermetrics
```

`--run-powermetrics` runs the same case matrix but also samples `powermetrics --samplers tasks --show-process-gpu --show-process-energy --show-process-samp-norm` and `powermetrics --samplers gpu_power` for each case. This requires an interactive sudo prompt. The per-case reports include raw powermetrics output, matched z-pet/WebKit process rows, CPU ms/s, GPU ms/s, wakeups, package idle wakeups, energy impact when available, and system GPU active residency. Treat the `top` CPU table as a smoke metric; it is not a complete power proxy on macOS.

## Chat Transport Smoke

Use these helpers when verifying the low-sensitivity AI chat trace transport on Windows:

```bash
npm run smoke:chat-transport:dev
npm run smoke:chat-transport:prod
```

The production mode expects `src-tauri/target/release/z-pet.exe`; run `npm run tauri:build -- --bundles nsis` first when it is missing. Trace events are read from the WebView2 `Local Storage/leveldb` directories under `%LOCALAPPDATA%\com.qzq.zpet` for both dev and production. The helper copies the LevelDB files before reading so it can poll while WebView2 holds the live database lock. LevelDB access uses the dev-only `classic-level` package; it normally uses prebuilt native binaries, but `npm ci` may require MSVC build tools on machines without a matching prebuild.
