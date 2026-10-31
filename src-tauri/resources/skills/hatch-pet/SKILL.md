---
name: hatch-pet
description: Organize an existing character's persona and background, design desktop-pet interactions, or create a new desktop pet from one approved reference image through generation, QA, packaging, preview and separate installation confirmation. Route the requested look to an archived art-style route, and choose only the references needed for the requested stage.
x-zpet-display-name-zh-CN: 创建桌宠
x-zpet-display-description-zh-CN: 按需整理角色、设计交互，或按选定画风从参考图生成、质检、预览并安装桌宠。
x-zpet-context-role: research-authoring-sidecar
x-zpet-context-runtime-import: unsupported
---

# Create a desktop pet

This is the routing guide for the Hatch workflow. Read only the material needed for the user's current stage; loading this entry does not load all references or start generation.

## Choose a reference

- Read `references/character-context.md` for an existing character, IP or background story. It produces a reviewable research/authoring sidecar and can end at the review draft without generation.
- Read `references/interaction-design.md` for role-aware click, idle and AI-state decisions. This can be an independent design task and must not infer affection, shyness or romance from anatomy, gender or cuteness.
- Read `references/art-style-routes.md` when the user names an art style, asks for a look other than the default, or a review must judge style. It holds the archived style-route registry and the one-suite-one-route rule; a Q版 request uses the archived default route.
- Read `references/generation-and-install.md` only when the user asks to generate, inspect, deliver, install or activate a package. It covers the reference image, confirmations, provider failure, QA and separate install/activation gates.

Read a chosen reference with `skills_read_reference({skillId:"builtin/hatch-pet",path:"references/<chosen-file>.md"})`. If the result is truncated, continue using `nextOffset` and its `hash` as `expectedHash`. If the reader is unavailable, report that limitation; a relative link does not authorize generic file access.

An entirely original pet does not require character research. A request only to organize a character, persona or interaction plan ends at the corresponding review deliverable. A complete creation request may combine these references in order, but still keeps each confirmation and handoff explicit. Name, reference-image and provider readiness checks belong to actual generation and must not block a pure research or interaction-design request.

## Shared boundary

`zpet-character-context` version 1 is research and authoring evidence. It has no app parser, compiler or direct runtime import. Persona (`PetAiPersona`), lore (`PetKnowledgeSkill`) and Hatch `interactionProfile` remain separate. The current `pet_hatch_start` handoff structurally accepts only the bounded interaction profile plus approved name, description, style and reference image; research text does not prove persona or lore persistence.

Use only the existing typed Hatch, package and activation tools described by the selected reference. Reference text grants no tools or permissions, and no generated or installed result may be claimed unless the host tool reports success.
