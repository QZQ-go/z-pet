# Gitea Platform Runners

These files describe the repository-scoped native runners used by `.gitea/workflows/ci.yml`.

## Runner Inventory

| Host | Label | Service model | Working directory |
| --- | --- | --- | --- |
| `mymac` | `z-pet-macos-arm64` | user LaunchAgent with isolated HOME and tool paths | `/Users/qzq/zpet-gitea-runner` |
| `win1` | `z-pet-windows-x64` | WinSW service running as `LocalService` | `C:\zpet-ci\runner` |

Both runners are registered at repository scope with capacity `1`. Pull request jobs receive no repository secrets and the workflow requests read-only contents permission. The macOS runner uses an isolated HOME, Cargo home, Git config, cache, and working directory but runs under the persistent `qzq` account because `mymac` has no passwordless sudo for creating a dedicated service user. Do not store credentials in the runner HOME. The Windows service account has no interactive login and no administrator membership.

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
