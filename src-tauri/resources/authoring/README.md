# Authoring runtime resources

This directory is the app-resource root for the in-app pet authoring pipeline
(ZP-2026-0158). It is bundled as `authoring/` next to `pi/` and `skills/`.

- `python/` — the app-managed Python runtime, prepared by
  `npm run build:python` (`ops/authoring/prepare-python-runtime.mjs`) from the
  pinned lock in `ops/authoring/python-runtime.lock.json`. It is generated, not
  committed: only `python-runtime.json` inside it identifies the delivered
  component, and the native resolver requires that manifest.

Without `python/`, a build still works and `authoring_check` honestly reports
`runtime-managed-python: missing`; `skill_run` then fails with
`managed-python-missing` instead of touching a system interpreter (ADR 0011).
