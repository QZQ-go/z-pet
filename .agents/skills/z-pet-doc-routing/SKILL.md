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
- Active implementation plans, migrations, or wave-based work: read `docs/development/README.md`, then the relevant active task document.
- External ecosystem research or future direction: read `docs/navigation/` documents as research input only; do not treat them as current product or architecture commitments.
- Draft ideas: treat `docs/draft/` as uncommitted collaboration notes until promoted to product, architecture, design, or development docs.
- Troubleshooting history: use `docs/learning/` for clues, then verify against current code and architecture docs.
- Open issues: use `docs/issue/` as known-risk records; if a fix is completed, update or move the issue only after verifying the current fact.

## Default Search Hygiene

For broad `rg` searches, exclude generated output, local references, worktrees, and completed development history by default:

```bash
rg "pattern" \
  --glob '!dist/**' \
  --glob '!src-tauri/target/**' \
  --glob '!src-tauri/gen/schemas/**' \
  --glob '!.worktrees/**' \
  --glob '!docs/development/done/**' \
  --glob '!local/reference/**'
```

Search `docs/development/done/**`, `docs/learning/**`, or `docs/issue/closed/**` only when the task explicitly needs historical context or regression archaeology.

## After Implementation

If the code change makes a documented state, todo, status filename, or development task stale, update the relevant document before finishing. For architecture documents, follow the status naming rules in `docs/architecture/INDEX.md`.
