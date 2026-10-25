---
name: z-pet-ui-workflow
description: Follow z-pet UI, visual design, control console, context menu, layout, CSS, browser verification, and visual QA workflow. Use for changes touching src/console, src/styles, pet UI, control surfaces, settings panels, desktop-pet UI, or other user-facing frontend surfaces.
---

# Z-Pet UI Workflow

Use this skill for UI-facing z-pet changes. It complements `$z-pet-doc-routing`; use both when the task also needs broader architecture or product routing.

## Required Reading

1. Read `docs/README.md`, then `docs/design/ui-reference-surfaces.md` and `docs/design/ui-agent-contract.md`; choose the closest user-approved live surface and inspect its UI and source.
2. Read the relevant surface document directly: for example, `docs/design/control-console-ui-design.md` for the console or `docs/design/desktop-pet-ui-design.md` for the pet card / stage. Use `docs/design/INDEX.md` only when locating a document or checking its scope.
3. Add `ui-north-star.md` when changing product character or global visual direction, and `modern-desktop-tool-ui-design.md` when changing a settings / authoring window's structure or density. Read `ui-governance.md` for changes involving shared tokens, shell, primitives or adapters. These files are under `docs/design/`.

Do not repeat unchanged reading already available in the session or follow a full index-to-index chain.

## Implementation Rules

- Start from the approved AI settings, interaction blueprint, or shortcut/settings patterns listed in `ui-reference-surfaces.md`. Match the task, not every detail of an entire page. Retired playground blueprints and external brand studies are historical evidence.
- Use shared tokens and appropriate primitives. The UI reference playground checks small component states; do not maintain copied production pages there or require a prototype for ordinary UI edits.
- Typography, spacing, and radii are design choices to verify visually, not universal numeric gates.
- Keep operational tool surfaces dense, calm, and scannable rather than marketing-like.
- Use stable dimensions for fixed-format controls, toolbars, tiles, and counters so labels or hover states do not shift layout.
- Do not submit local visual QA screenshots or baseline PNGs to Git. If visual QA needs a durable record, write the URL, viewport, DPR, date, DOM/overflow metrics, and observation into the relevant development document.

## Verification

Run focused tests for the touched surface when available. For meaningful frontend visual changes, use the local dev server and a browser to inspect the real surface at `1100x760`, `820x620`, and `560x420` (desktop window fallbacks, not a mobile product target). Check overflow, overlap, assets, main actions, and relevant keyboard/focus states. Shared-layer changes also need a real consumer check. Record URL, viewport, DPR, overflow metrics, and observations; screenshots stay local.
