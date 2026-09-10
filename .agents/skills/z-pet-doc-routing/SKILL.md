---
name: z-pet-doc-routing
description: Route z-pet code, documentation, architecture, product, design, runtime, asset, AI, Tauri, or development tasks to the right repository documents before implementation. Use when working in /Users/qzq/Project/z-pet and deciding which docs or code areas to inspect before making changes.
---

# Z-Pet Doc Routing

Use this skill as the project-specific document router. It complements `AGENTS.md`: hard rules stay there, while this skill expands the "what should I read for this task?" workflow.

## Required Start

1. Read `docs/README.md` before code work.
2. Read `docs/AGENT_NAV.md` for task-to-document and task-to-code mapping.
3. Read the relevant `INDEX.md` or `README.md` inside the target docs area before relying on individual files.

## Routing

- Architecture or code boundaries: read `docs/architecture/INDEX.md`, then the matching `docs/architecture/**` document from `docs/AGENT_NAV.md`.
- Product behavior or user capability: read `docs/product/INDEX.md`, then the matching product document.
- Visual design, layout, interaction, or UI governance: use `$z-pet-ui-workflow`.
- Active tasks, plans, migrations, or wave-based work: read `docs/tasks/INDEX.md` (task board), then the task file in its state directory. Task state is authoritative via directory location; tasks use `ZP-YYYY-NNNN` IDs (`rg "ZP-2026-NNNN" docs/`).
- Cross-cutting decisions (ADR): read `docs/KB/decisions/README.md`.
- External ecosystem research or future direction: new material lives under `docs/material/`; legacy research reports remain in `docs/navigation/` as historical input only; do not treat them as current product or architecture commitments.
- Event trail / audit: read `docs/records/` (append-only ledger, renamed from `docs/logs/` on 2026-09-09; conclusions must be distilled into KB-side docs, records are not a source of truth).
- Draft ideas: treat `docs/draft/` as uncommitted collaboration notes until promoted to product, architecture, design docs, or a `docs/tasks/` task.
- Troubleshooting history: use `docs/learning/` for clues, then verify against current code and architecture docs.
- Legacy task history: `docs/development/` and `docs/issue/` are frozen migration-era archives (pre 2026-09-04); do not add new task bodies there — create tasks under `docs/tasks/` instead.

## Default Search Hygiene

For broad `rg` searches, exclude generated output, local references, worktrees, and completed development history by default:

```bash
rg "pattern" \
  --glob '!dist/**' \
  --glob '!src-tauri/target/**' \
  --glob '!src-tauri/gen/schemas/**' \
  --glob '!.worktrees/**' \
  --glob '!docs/development/done/**' \
  --glob '!docs/tasks/done/**' \
  --glob '!local/reference/**'
```

Search `docs/development/done/**`, `docs/tasks/done/**`, `docs/learning/**`, or `docs/issue/closed/**` only when the task explicitly needs historical context or regression archaeology.

## After Implementation

If the code change makes a documented state, todo, status filename, or task stale, update the relevant document before finishing. For architecture documents, follow the status naming rules in `docs/architecture/INDEX.md`; for tasks, move the file to the new state directory with `git mv` and update `docs/tasks/INDEX.md`.
