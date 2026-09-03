# Gitea Platform Runners

These files describe the repository-scoped native runners used by `.gitea/workflows/ci.yml`.

## Deployment Roles

| Platform | Label | Service model | Working directory |
| --- | --- | --- | --- |
| macOS ARM64 | `z-pet-macos-arm64` | user LaunchAgent with isolated HOME and tool paths | `/Users/qzq/zpet-gitea-runner` |
| Windows x64 | `z-pet-windows-x64` | WinSW service running as `LocalService` | `C:\zpet-ci\runner` |
| Linux container | `z-pet-linux-container` | root runner daemon with unprivileged per-job Docker containers | `/opt/gitea-runner/z-pet-linux-container` |

All runners are registered at repository scope with capacity `1`. Pull request jobs receive no repository secrets and the workflow requests read-only contents permission. Server-side CI does not initialize the private `tools/z-pet-tool` submodule because the repository-scoped token cannot read a second private repository; run `npm run check:submodules` locally before committing as required by the repository workflow. Fork pull requests run only the containerized Ubuntu checks and are not dispatched to the native macOS or Windows host runners. Review workflow changes before approving a fork pull request run.

The Linux job fetches source directly from Gitea, including `refs/pull/<number>/head` for pull requests, so it does not depend on GitHub-hosted checkout actions. It removes the authenticated Git remote before running repository code.

The Linux template is the only runner used by fork pull request checks. The runner daemon remains root to access Docker, but jobs run in unprivileged containers with no host workdir bind, no privileged mode, no Docker socket mount, and no writable Gitea token.

The macOS template uses an isolated HOME, Cargo home, Git config, cache, and working directory. It also launches the runner through `sandbox-exec`, blocks the runner's access to common personal-data paths, and clears `SSH_AUTH_SOCK`. This is a defense-in-depth boundary rather than a replacement for a dedicated CI account. The Windows service must run as `LocalService`, which has no interactive login and no administrator membership; verify the installed service identity because updating the WinSW XML does not change an already-installed service account automatically.

This directory is the source of truth for the reusable workflow and service templates, not for live host aliases or access details. Keep private machine mappings and current service state in the operator's private automation documentation.

The Git service is deployed below `/gitea`. The host runner Git config contains a narrowly scoped `url.*.insteadOf` rewrite so the checkout action's `https://qzq.world/...` URL resolves to the Gitea service path while retaining the runner-provided temporary authorization header. The macOS path intentionally contains no spaces because host-mode runner 2.x command execution does not safely quote space-containing working directories.

The runner registration token is never stored in this directory. It is used once to create the local `.runner` registration file, whose permissions must remain limited to the service identity.

## Operations

macOS status and restart:

```bash
launchctl print gui/$(id -u)/com.qzq.zpet-gitea-runner
launchctl kickstart -k gui/$(id -u)/com.qzq.zpet-gitea-runner
```

Windows status and restart from an elevated PowerShell:

```powershell
Get-Service zpet-gitea-runner
Restart-Service zpet-gitea-runner
```

An offline platform runner leaves its required job queued. Restarting the host or service reconnects it automatically. Host-mode jobs are native compile checks only; Windows DComp, transparent hit testing, tray, WebView2, and other interactive behavior still require an explicit desktop smoke when affected.

To upgrade runner 2.x, stop the service, replace only the runner binary with a verified release of the same major series, and start the service. The `.runner` registration file remains valid.
