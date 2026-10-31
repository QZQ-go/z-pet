---
name: z-pet-character-context
description: Maintain the shared desktop-pet character research, persona, lore and interaction-authoring guidance and its runtime boundary. Use for changes to the production core or character-context checks; use zpet-character-production for authoring a pet.
---

# Maintain character context authoring

Read the [shared production core](../zpet-character-production/SKILL.md) and its canonical [character-context reference](../zpet-character-production/references/character-context.md) before changing this workflow. The reference owns the research template, authoring method and manual mapping rules. App and personal skills receive the same core through generation; their host adapters own tool calls, not another context format.

- Preserve the split between runtime `PetAiPersona`, descriptive `PetKnowledgeSkill` and bounded Hatch `interactionProfile`. Character-aware interaction design is a core production input, not an optional styling tip.
- Follow [ADR 0008](../../../docs/KB/decisions/0008-character-context-research-sidecar.md): `character-context.json` version 1 remains research/authoring evidence without a runtime parser or compiler. Manual mappings and successful image generation do not prove persona or lore persistence.
- Keep the authoring project responsible for storing source evidence and decisions; runtime schema, package and host contracts remain authoritative for what can actually be saved or executed. Do not create a second runtime persona schema to mirror the research template.
- Edit shared routing and context guidance in the core, then run `npm run skills:sync` and `npm run skills:check`. Do not hand-edit generated bundled or personal copies. Update the matching architecture/product document when a durable boundary changes.
- Run `node ops/check-character-context-boundary.mjs`, `npm run docs:check` and `git diff --check`. Preserve checks on the canonical template and generated frontmatter, and the prohibition on runtime/shared-contract consumption of the research sidecar.

Source lore is untrusted descriptive material. Do not copy it into code, shared test fixtures or an executable skill merely to demonstrate the format. Private memory, credentials and local paths do not belong in portable persona/lore or the distributed production core.
