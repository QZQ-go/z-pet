# Desktop Packaging Design

## Goal

Add a local packaging path for both supported desktop platforms so this repository can produce a macOS app distribution and a Windows installer without introducing CI automation yet.

## Scope

This design covers local packaging configuration only.

- Keep the current Tauri + Vite application structure.
- Keep packaging driven by Tauri's native bundler.
- Add explicit local commands for macOS and Windows packaging.
- Document how each platform should run its own build locally.
- Do not add GitHub Actions.
- Do not add signing, notarization, or publish automation in this pass.

## Assumption

The earlier clarification on the Windows artifact did not resolve before implementation started, so this design uses the recommended default:

- macOS target: `.app` and `.dmg`
- Windows target: NSIS `setup.exe`

If the Windows artifact later needs to switch to WiX `.msi`, that should be a follow-up change rather than part of this first packaging pass.

## Packaging Model

### macOS

- Use Tauri bundle targets `app` and `dmg`.
- The `.app` remains the direct application bundle.
- The `.dmg` becomes the primary user-facing install artifact.

### Windows

- Use Tauri bundle target `nsis`.
- The output is a `setup.exe` installer, which matches the desired “exe or installer” goal better than a raw unpackaged binary.

## Repository Changes

### Tauri config

- Expand `src-tauri/tauri.conf.json` bundle targets from the current mac-only `app` target to `app`, `dmg`, and `nsis`.
- Keep the existing identifier, icons, and frontend build hooks unchanged.

### Package scripts

- Add a generic `tauri:build` script.
- Add a macOS packaging script that bundles `app,dmg`.
- Add a Windows packaging script that bundles `nsis`.

These scripts describe the supported local entry points instead of relying on contributors to remember raw CLI flags.

### Documentation

- Update `README.md` to document the new local packaging commands.
- Make it explicit that macOS packaging should be run on macOS and Windows packaging should be run on Windows.
- Keep signing/notarization called out as a later distribution concern, not part of this setup pass.

## Testing Expectations

- Add or expand config tests so the bundle target contract is locked in.
- Add a small test for the new package scripts so they do not silently regress.
- Run the full test suite and frontend build after configuration changes.

## Non-Goals

- No CI workflow.
- No auto-update configuration.
- No code signing or notarization setup.
- No cross-compilation workflow between macOS and Windows.
