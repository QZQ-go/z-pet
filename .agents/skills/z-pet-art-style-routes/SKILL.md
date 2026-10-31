---
name: z-pet-art-style-routes
description: Maintain z-pet's archived art style routes so a pet's look is a named, reproducible choice instead of a copy-pasted prompt block. Use when adding or changing a style route, when the Q版 default or its fingerprint changes, or when reconciling the bundled hatch-pet skill with the authoring toolchain.
---

# z-pet art style routes

The canonical registry and the executable prompt masters live in the authoring toolchain, not in this repository: the separate `z-pet-tool` repository (Gitea `QZQ/z-pet-tool`), at `prompts/styles/README.md` and `prompts/styles/<route-id>/`. Those are repository-relative paths inside that repository, so nothing here depends on where it is cloned locally. This repository never vendors the registry. If no checkout of `z-pet-tool` is reachable, say so and stop before changing a route: the snapshot below can be read and reviewed, but a route cannot be added to or promoted without its master.

The shipped surface inside this repository is the snapshot [art-style-routes.md](../../../src-tauri/resources/skills/hatch-pet/references/art-style-routes.md), the style guardrail in [generation-and-install.md](../../../src-tauri/resources/skills/hatch-pet/references/generation-and-install.md), and the routing entry in [hatch-pet/SKILL.md](../../../src-tauri/resources/skills/hatch-pet/SKILL.md).

When working in the repository:

- keep the bundled reference a snapshot: routing rules, fingerprints and status only — never a second copy of a prompt master;
- when a route's master or fingerprint changes, update the snapshot and bump its stated version in the same work; on conflict the toolchain registry wins;
- keep the default honest: `q-chibi-cel` is the default because delivered suites proved it, not because it is the only legal style. Do not reintroduce wording that forbids or warns against other routes;
- only delivered suites may be named as proof of a route; never name an in-progress, reworking or rejected suite as an example or as a style anchor;
- keep style out of runtime code and package contracts: the app passes a free-text style note and the toolchain owns the wording, so no chibi string, prompt template or route id belongs in `src/` generation paths;
- never check official or third-party reference art into the repository; keep it under the ignored `local/` tree;
- run `npm run docs:check` and `git diff --check` before handoff.
