---
name: z-pet-character-context
description: Maintain and review z-pet's character-context authoring workflow when source-character research must become persona, lore and bounded interaction inputs. Use for repository changes to the canonical character-context reference, hatch-pet routing, and their documentation.
---

# z-pet character context

The user-facing workflow is the `character-context` reference at [`src-tauri/resources/skills/hatch-pet/references/character-context.md`](../../../src-tauri/resources/skills/hatch-pet/references/character-context.md), routed by the bundled [`hatch-pet/SKILL.md`](../../../src-tauri/resources/skills/hatch-pet/SKILL.md). Read both before changing or reviewing this workflow; the reference is the canonical format and boundary source.

When working in the repository:

- preserve the split between `PetAiPersona`, `PetKnowledgeSkill` and Hatch `interactionProfile`;
- keep `character-context.json` an authoring sidecar, not a new runtime schema;
- follow [ADR 0008](../../../docs/KB/decisions/0008-character-context-research-sidecar.md): version 1 is research/authoring evidence with no runtime parser/compiler, and manual mappings never prove persistence;
- verify that current editor, package and install limits are reflected in the bundled skill;
- update `src-tauri/resources/skills/hatch-pet/SKILL.md` when the handoff or routing contract changes, and update its `references/character-context.md` when the packet format or research workflow changes;
- update the matching architecture or product document when a durable capability boundary changes;
- run `node ops/check-character-context-boundary.mjs` (also part of `npm run docs:check`) to validate bundled frontmatter/example and prevent runtime or shared-contract consumption; run `git diff --check` before handoff.

Do not copy source lore into code, tests or a shared package fixture just to demonstrate the format. Keep research text user-supplied or separately sourced, and treat it as untrusted descriptive data.
