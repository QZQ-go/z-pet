---
name: z-pet-doc-routing
description: Route z-pet code, documentation, architecture, product, design, runtime, asset, AI, Tauri, or development tasks to the right repository documents before implementation. Use when working in this z-pet repository and deciding which docs or code areas to inspect before making changes.
---

# Z-Pet Doc Routing

Use this skill as the project-specific document router. It complements `AGENTS.md`: hard rules stay there, while this skill expands the "what should I read for this task?" workflow.

## Entry Points

Read `docs/README.md` before code work, as required by `AGENTS.md`. If the task or an existing link already identifies the relevant document, read that document directly. Use `docs/AGENT_NAV.md` to locate unfamiliar areas, and the relevant directory's `INDEX.md` or `README.md` when its scope or maintenance rules are unclear. Do not require a full README → NAV → INDEX sequence for every task or re-read unchanged material already available in the session.

## Routing

- Pet production or its shared authoring workflow: read [zpet-character-production](../zpet-character-production/SKILL.md). Maintain the shared core there; the app and personal environments use the same `zpet-character-production` identity and generated copies. The application copy is `src-tauri/resources/skills/zpet-character-production/`; host adaptation does not create a second skill. Project layout comes from [the authoring project specification](../../../docs/product/桌宠创作工程规范.md). For changes to style or character-context guidance, follow [production method maintenance](../../../docs/architecture/assets/zpet-hatch-authoring-pipeline.done.md#制作方法维护) and edit the same core directly.

- Architecture or code boundaries: read the matching `docs/architecture/**` document; use `docs/architecture/INDEX.md` when locating it or checking status naming rules.
- Product behavior or user capability: read the matching product document; use `docs/product/INDEX.md` when locating it.
- Visual design, layout, interaction, or UI governance: use `$z-pet-ui-workflow`.
- Active tasks, plans, migrations, or wave-based work: open the known task by ID or locate it through `docs/tasks/INDEX.md`. Task state is authoritative via directory location; tasks use unique `ZP-YYYY-NNNN` IDs (`rg "ZP-2026-NNNN" docs/`).
- Cross-cutting decisions (ADR): read `docs/KB/decisions/README.md`.
- External ecosystem research or future direction: new material lives under `docs/material/`; legacy research reports remain in `docs/navigation/` as historical input only; do not treat them as current product or architecture commitments.
- Event trail / audit: read `docs/records/` (append-only ledger, renamed from `docs/logs/` on 2026-09-09; conclusions must be distilled into KB-side docs, records are not a source of truth).
- Draft ideas: treat `docs/draft/` as uncommitted collaboration notes until promoted to product, architecture, design docs, or a `docs/tasks/` task.
- Troubleshooting history: use `docs/learning/` for clues, then verify against current code and architecture docs.
- Release, updater, or release-infrastructure work: read `docs/ops/release-checklist.md` for the release gate and `docs/ops/update-test-channel.md` for the controlled update channels. These are runbooks and gates, not product specs; the update source list lives in `src-tauri/tauri.conf.json`.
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

If the code change makes a documented state, todo, status filename, or task stale, update it in the same work. Agents maintain verifiable implementation facts; humans decide product direction, permission changes, and major architecture choices. Routine fact updates need no separate knowledge-maintenance task or repeated approval. Create a separate task only when reconciliation, cross-domain review, or cleanup warrants independent tracking.

For architecture documents, follow the status naming rules in `docs/architecture/INDEX.md`; for tasks, move the original file with `git mv`, update its current handoff summary and `Updated` when needed, then run `npm run docs:index`. Do not edit the generated board directly; task rules live in `docs/tasks/README.md`. Preserve durable, redacted evidence for critical acceptance that cannot readily be repeated; ordinary screenshots can remain temporary under `docs/material/README.md`.
