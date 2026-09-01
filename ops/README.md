# Ops Scripts

`ops/` contains local maintenance and verification helpers for this package.

## Dev Pet Launcher

Use this helper to launch the desktop pet dev instance with an explicit, mutually exclusive renderer mode instead of hand-assembled env vars. It refuses to start when port 1420 is already listening (another branch's instance or an orphaned vite process).

```bash
npm run dev:pet              # webview renderer (default)
npm run dev:pet:native       # native layered window spike (owns host visibility)
npm run dev:pet:dcomp        # dcomp companion diagnostic window (host stays visible)
npm run dev:pet:dcomp:solid  # dcomp solid-color visibility smoke
npm run dev:pet:dcomp:flip   # dcomp 3d flip smoke
```

Use `node ops/launch-dev-pet.mjs <mode> --dry-run` to print the resolved env without launching. Mode semantics are documented in `docs/development/2026-08-28-dcomp-revival-roadmap.md`.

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

## Native Renderer Validation Runner

Use this Windows-only helper when collecting evidence for the deferred native renderer route in `docs/development/deferred/2026-06-27-windows-native-pet-renderer-roadmap.md`. It starts the Tauri dev app for each matrix case, waits for the expected WebView or native layered window title, invokes the visible-pet measurement helper, and then stops the spawned process tree.

Preview the commands first:

```bash
npm run ops:run-native-renderer-validation -- --matrix smoke --dry-run
```

Short startup / sampling smoke:

```bash
npm run ops:run-native-renderer-validation -- --matrix smoke
```

Formal dev idle candidate matrix:

```bash
npm run ops:run-native-renderer-validation -- --matrix idle-dev --duration-seconds 30 --repeat-runs 3 --repeat-gap-seconds 5
```

Release-profile dev idle candidate matrix:

```bash
npm run ops:run-native-renderer-validation -- --matrix idle-release-dev --duration-seconds 30 --repeat-runs 3 --repeat-gap-seconds 5
```

The release-profile matrix starts `tauri dev` with `--release` while preserving the native 640px / 30fps layered renderer path.

Packaged app idle smoke:

```bash
npm run ops:run-native-renderer-validation -- --matrix packaged-smoke --app-exe "C:\Program Files\z-pet\z-pet.exe"
```

The packaged smoke starts the explicit `--app-exe` directly instead of `tauri dev`, records the packaged launch path in `RUN_PLAN.md` and `window.json`, samples with `--mode production`, and only stops the process tree started by this run. Before running it, install or unpack the Windows package yourself and enable the experimental renderer preference in that app data profile. Until validation-profile isolation lands, do not use this command against real user data unless you intentionally accept that existing app-scoped preferences are being used.

Native action-switch candidate matrix:

```bash
npm run ops:run-native-renderer-validation -- --matrix action-switch-dev --duration-seconds 30 --repeat-runs 3 --repeat-gap-seconds 5
```

The action-switch matrix enables the dev-only `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE=idle-once-loop-idle` hook. During each sample it dispatches `feedback-head-pat`, then `rest-phone`, then stops back to idle so native frame-cache replacement can be observed without manual clicking.

Repeated action-switch soak matrix:

```bash
npm run ops:run-native-renderer-validation -- --matrix action-soak-dev
```

The soak matrix enables `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE=idle-once-loop-idle-repeat` and runs the repeated native action-switch candidate at `3 runs x 90s` by default. Use command-line duration and repeat overrides only for local smoke, not formal release evidence.

Flip parity candidate matrices:

```bash
npm run ops:run-native-renderer-validation -- --matrix flip-parity-dev --duration-seconds 30 --repeat-runs 3 --repeat-gap-seconds 5
npm run ops:run-native-renderer-validation -- --matrix flip-parity-release-dev --duration-seconds 30 --repeat-runs 3 --repeat-gap-seconds 5
npm run ops:run-native-renderer-validation -- --matrix flip-parity-packaged-smoke --app-exe "C:\Program Files\z-pet\z-pet.exe"
```

The dev and release-profile flip parity matrices enable `VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE=idle-working-idle-once-loop-idle`. The sequence dispatches `toggle-working` twice, then `feedback-head-pat`, `rest-phone`, and stop back to idle through the normal runtime command path. The packaged flip parity smoke starts the explicit packaged app path and records a manual action scenario; before running it, enable the experimental renderer preference in that app data profile, then manually observe or trigger idle -> working, working -> idle, once -> idle, and loop switch handoffs during the sample window. Use the reports for GDI / USER / timer / cached-frame cleanup evidence, and pair them with manual visual observations.

The runner writes reports under `local/performance/visible-pet/native-renderer-validation/` by default. Each run includes a `RUN_PLAN.md`; each case writes `window.json`, launch stdout / stderr logs, and the measurement report. These reports remain gitignored; copy only concise, reviewed observations into the active roadmap. The helper does not replace manual observation for transparency, drag, click-through, right-click control entry, DPI / multi-display behavior, action-switch visual correctness, or release-package validation.

When a matrix is interrupted after some cases already wrote reports, resume the missing cases with repeated `--case-id` filters:

```bash
npm run ops:run-native-renderer-validation -- --matrix idle-dev --case-id native-30fps-320-dev --case-id native-30fps-640-dev --output-dir local/performance/visible-pet/native-renderer-validation/<existing-run>
```
