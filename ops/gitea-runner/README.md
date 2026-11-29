# Gitea Platform Checks

The [Gitea workflow](../../.gitea/workflows/ci.yml) runs the shared checks with
`npm test`, `npm run build`, and `npm run docs:check`. The macOS Apple Silicon job
prepares bundled Pi resources before running Rust tests and building the application.
It keeps `CARGO_TARGET_DIR` in a stable runner-home cache across per-run workspaces,
allowing compatible debug and release artifacts to be reused.
The [manual Windows workflow](../../.gitea/workflows/windows-manual.yml) builds an x64
NSIS installer and verifies the installed runtime and single-instance behavior.
Windows desktop validation requires a session that can open WebView2 windows.

The Windows smoke uses [an isolated Tauri configuration](../pi/tauri.windows-ci.conf.json)
and [the installed-runtime checker](../pi/check-installed-runtime-windows.mjs).
Keep a desktop validation result for release candidates that have no available
Windows CI runner.

Service setup and current host mappings are maintained in the operator's private
runbook. The [source migration checklist](../../docs/ops/public-source-migration-checklist.md)
tracks replacement of these workflows. Fork pull requests on GitHub require an
isolated check environment with read-only repository access and no release credentials.
