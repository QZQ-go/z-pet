---
name: z-pet-submodule-delivery
description: Deliver changes that touch z-pet's tools/z-pet-tool git submodule, including separate submodule commits, pushes, parent repository pointer updates, and npm run check:submodules validation. Use whenever modifying, reviewing, committing, or pushing tools/z-pet-tool.
---

# Z-Pet Submodule Delivery

Use this skill whenever `tools/z-pet-tool` is in scope. The submodule is an independent repository for the pet asset production toolchain and is not a runtime dependency of the Tauri app.

## Boundaries

- Do not directly import or reference `tools/z-pet-tool` from `src/pet-runtime.ts`, `src/pet-image-manager.ts`, or other Tauri runtime code.
- Treat changes inside `tools/z-pet-tool` and changes in the parent repo as separate Git deliveries.
- Avoid mixing unrelated parent-repo edits into the submodule commit or unrelated submodule edits into the parent commit.

## Delivery Workflow

1. In `tools/z-pet-tool`, inspect status and finish the submodule change.
2. Commit and push inside the submodule repository.
3. Return to the parent repo and inspect `git status --recurse-submodules`.
4. Stage and commit the updated `tools/z-pet-tool` submodule pointer in the parent repo.
5. Push the parent branch.
6. Run `npm run check:submodules` before final handoff or machine transfer.

## Failure Handling

If `npm run check:submodules` fails, fix the reported condition first: uncommitted submodule content, an unstaged parent pointer, or a submodule commit that has not reached the remote tracking branch.
