---
name: z-pet-art-style-routes
description: Maintain the shared desktop-pet art-style methods, route evidence and generated distributions. Use when changing route fingerprints, prompt masters, acceptance rules or style ownership; use zpet-character-production for making a pet.
---

# Maintain art-style routes

The author-facing route lives in [the shared production core](../zpet-character-production/references/art-style-routes.md). Its [style registry](../zpet-character-production/references/styles/README.md), per-route `route.json` and `prompt-master.md` are the only editable method sources. Read the selected route before changing it. App, personal and toolchain copies are generated distributions, not independent snapshots.

- Keep the registry about choosing a style and the route files about its fingerprint, references, execution evidence and acceptance. Host commands belong to the production tool adapters; private providers and directories belong to personal configuration.
- Preserve each supplied reference's explicit role. A route may use one image for identity and another for style; do not impose an identity-only rule on all routes.
- Keep defaults and evidence honest. Different suites may use different routes; only accepted delivered suites prove `validated`, and missing historical model evidence stays unknown.
- Distinguish a route's appearance choice from image-processing constraints. A dark outline directly meeting the background and an opaque white sticker border are different valid choices; do not turn one route's appearance into a global prohibition.
- Preserve existing measurements, corrections and candidate status. Model comparisons describe their recorded samples, not universal capabilities. Keep reference artwork and private evidence locations outside the shared skill.
- Edit the core first, then run `npm run skills:sync` and `npm run skills:check`. Synchronize configured personal/toolchain targets through the same command and its receipt; do not hand-edit the bundled `hatch-pet` references or toolchain compatibility copy. `route.md` is a generated readable projection of `route.json`, not another editable master.
- Before handoff run `npm run docs:check` and `git diff --check`; durable capability changes also update the matching architecture or product document.
