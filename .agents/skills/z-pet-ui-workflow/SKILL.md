---
name: z-pet-ui-workflow
description: Follow z-pet UI, visual design, control console, context menu, layout, CSS, browser verification, and visual QA workflow. Use for changes touching src/console, src/styles, pet UI, control surfaces, settings panels, desktop-pet UI, or other user-facing frontend surfaces.
---

# Z-Pet UI Workflow

Use this skill for UI-facing z-pet changes. It complements `$z-pet-doc-routing`; use both when the task also needs broader architecture or product routing.

## Required Reading

1. Read `docs/README.md`.
2. Read `docs/design/INDEX.md`.
3. Read `docs/design/ui-north-star.md`, `docs/design/ui-agent-contract.md`, and `docs/design/ui-governance.md`.
4. For control console work, also read `docs/design/modern-desktop-tool-ui-design.md` and `docs/design/control-console-ui-design.md`.
5. For desktop pet card or stage work, read `docs/design/desktop-pet-ui-design.md`.
6. For context menu or resize controls, read the matching documents listed in `docs/AGENT_NAV.md`.

## Implementation Rules

- Follow the existing visual language and component patterns before introducing new ones.
- Keep operational tool surfaces dense, calm, and scannable rather than marketing-like.
- Use stable dimensions for fixed-format controls, toolbars, tiles, and counters so labels or hover states do not shift layout.
- Do not submit local visual QA screenshots or baseline PNGs to Git. If visual QA needs a durable record, write the URL, viewport, DPR, date, DOM/overflow metrics, and observation into the relevant development document.

## Verification

Run focused tests for the touched surface when available. For meaningful frontend visual changes, start the local dev server, open the relevant view in the in-app browser, and check desktop and mobile-sized viewports for overflow, overlap, blank rendering, and broken assets.
