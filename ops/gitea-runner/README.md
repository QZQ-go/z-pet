# Gitea Platform Runners

These files describe the repository-scoped native runners used by `.gitea/workflows/ci.yml`.

## Deployment Roles

| Platform | Label | Service model | Working directory |
| --- | --- | --- | --- |
| macOS ARM64 | `z-pet-macos-arm64` | user LaunchAgent with isolated HOME and tool paths | `/Users/qzq/zpet-gitea-runner` |
| Windows x64 | `z-pet-windows-x64` | WinSW service running as `LocalService` (retired 2026-09-22) | `C:\zpet-ci\runner` |
| Linux container | `z-pet-linux-container` | root runner daemon with unprivileged per-job Docker containers | `/opt/gitea-runner/z-pet-linux-container` |

The Windows x64 runner was decommissioned on 2026-09-22 and deregistered from Gitea. The job moved to `.gitea/workflows/windows-manual.yml` (`workflow_dispatch` only): Gitea leaves a job queued instead of skipping it when no runner matches its label, so keeping the job in `ci.yml` would leave every push/PR run with a permanently queued windows job. The Windows template, service XML, and smoke-check steps below remain the source for re-registering a future runner with the same label.

All runners are registered at repository scope with capacity `1`. Pull request jobs receive no repository secrets and the workflow requests read-only contents permission. The asset toolchain `z-pet-tool` is a separate private repository (since 2026-10 it is no longer mounted as a submodule of this repository), so server-side CI never checks it out. Fork pull requests are not trusted execution sources: the workflow fails before checkout when the PR head repository is not `QZQ/z-pet`, so external PR code is not executed automatically on a self-hosted runner. Maintainers must review the change and, when needed, replay it from a trusted branch or an isolated disposable runner before merging.

Trusted same-repository pull requests, pushes, and manual runs fetch source directly from Gitea. The workflow removes the authenticated Git remote before running repository code on every operating system.

The Linux template is the only runner used by the guarded fork-PR gate. The runner daemon remains root to access Docker, but jobs run in unprivileged containers with no host workdir bind, no privileged mode, no Docker socket mount, and no writable Gitea token. The template also applies Docker CPU, memory, swap, and PID limits, with a 20-minute runner timeout. Network egress is still not an allowlist, so the host firewall or network boundary must provide that control.

The `checks` job image is pinned by digest in `.gitea/workflows/ci.yml` (`jobs.checks.container.image`) instead of following the runner default `ubuntu-latest` tag. That tag drifts, and the runner host cannot reliably download large layers from `docker.gitea.com` (2026-11-22: repeated `unexpected EOF`, every `checks` job stalled in `docker pull` until the 15-minute timeout). With a pinned digest, `docker pull` only re-checks the manifest once the layers are cached on the host. Bump the digest deliberately: pre-pull the new digest on the runner host, then change the workflow in a PR. `docker.m.daocloud.io/gitea/runner-images@<same digest>` is the fallback source when `docker.gitea.com` cannot serve the layers.

Do not replace the guarded `pull_request_target` flow with a plain `pull_request` workflow while repository-scoped self-hosted runner labels are attached. In Gitea, that would allow PR-controlled workflow content to request matching repository runners unless runner routing is separately isolated.

The macOS template uses an isolated HOME, Cargo home, Git config, cache, and working directory. It also launches the runner through `sandbox-exec`, blocks the runner's access to common personal-data paths, and clears `SSH_AUTH_SOCK`. This is a defense-in-depth boundary rather than a replacement for a dedicated CI account. The Windows service must run as `LocalService`, which has no interactive login and no administrator membership; verify the installed service identity because updating the WinSW XML does not change an already-installed service account automatically.

The macOS CI job stores Cargo build artifacts across its per-run workspaces in `$HOME/.cache/z-pet/cargo-target/macos-arm64` under that isolated HOME. `CARGO_TARGET_DIR` is exported through the workflow environment for both Rust tests and the Tauri release build, so Cargo can reuse compatible debug and release artifacts. The runner has capacity `1`, preventing concurrent jobs from writing to the shared target directory. This build cache is separate from the runner's Actions cache directory.
The macOS template exposes an optional, empty `ZPET_NODE_DOWNLOAD_PROXY` setting. When the host needs a proxy for `nodejs.org`, set it to the host's proxy URL in the installed LaunchAgent's `EnvironmentVariables`. `ops/pi/prepare-node-runtime.mjs` uses that value for the locked Node archive download; npm and other job traffic keep their existing configuration. The proxy path requires `curl` on PATH and preserves TLS verification and the pinned archive SHA-256 check.

This directory is the source of truth for the reusable workflow and service templates, not for live host aliases or access details. Keep private machine mappings and current service state in the operator's private automation documentation.

The Git service is deployed below `/gitea`. The host runner Git config contains a narrowly scoped `url.*.insteadOf` rewrite so the checkout action's `https://qzq.zone/...` URL resolves to the Gitea service path while retaining the runner-provided temporary authorization header. The macOS path intentionally contains no spaces because host-mode runner 2.x command execution does not safely quote space-containing working directories.

The runner registration token is never stored in this directory. It is used once to create the local `.runner` registration file, whose permissions must remain limited to the service identity.

## Operations

macOS status and restart:

```bash
launchctl print gui/$(id -u)/com.qzq.zpet-gitea-runner
launchctl kickstart -k gui/$(id -u)/com.qzq.zpet-gitea-runner
```

After changing the installed LaunchAgent plist, reload its definition; `kickstart` alone does not read the new environment. Wait until the runner is idle, validate the plist with `plutil -lint`, then run:

```bash
launchctl bootout gui/$(id -u)/com.qzq.zpet-gitea-runner
launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/com.qzq.zpet-gitea-runner.plist"
launchctl print gui/$(id -u)/com.qzq.zpet-gitea-runner
```

Windows status and restart from an elevated PowerShell:

```powershell
Get-Service zpet-gitea-runner
Restart-Service zpet-gitea-runner
```

An offline platform runner leaves its required job queued. Restarting the host or service reconnects it automatically. Windows CI builds a real NSIS installer, installs it silently, checks the bundled Pi/Node runtime, verifies repeated and concurrent startup, and uninstalls it. This requires a session that can create WebView2 windows; inability to start the pet is a failed check, not a skipped pass. DComp, transparent hit testing and other interactive behavior still need explicit desktop verification when affected.

The Windows smoke build merges `ops/pi/tauri.windows-ci.conf.json`: only the product name, executable name and application identifier differ from production. This keeps NSIS registry entries, process names, single-instance mutexes and Windows Known Folders separate from a developer's installed app. Changing `APPDATA` alone does not isolate Known Folders. The script rejects existing CI installation/data, stops only processes belonging to its temporary installation/WebView directory, and runs the NSIS uninstaller synchronously before deleting temporary data. NSIS toolchain downloads and WebView2 prerequisites must be available on the runner.

Run the same check locally on Windows from the repository root:

```powershell
npm run tauri:build -- --bundles nsis --ci --config ops/pi/tauri.windows-ci.conf.json
node ops/pi/check-installed-runtime-windows.mjs --bundle-dir "$PWD/src-tauri/target/release/bundle/nsis"
```

The check covers installation into a path containing spaces, resource hashes and private Node version, Pi startup with no system Node on PATH, a hidden pet restored by a second launch, four simultaneous cold launches settling to one visible pet, and removal of installed binaries/resources and uninstall registration. It hides the pet through its existing Ctrl+Alt+P handler by posting a native shortcut message to the CI process only; the shortcut must be available in that runner session. A Rust contract test detects changes to the shortcut ID. `--check-pi-runtime` also runs while the pet is alive. Windows runs the focused `single_instance` Rust tests; unrelated Unix-only Rust tests remain outside that job. If uninstallation fails, the temporary installation and uninstaller are preserved with a recovery path in the log.

To upgrade runner 2.x, stop the service, replace only the runner binary with a verified release of the same major series, and start the service. The `.runner` registration file remains valid.
