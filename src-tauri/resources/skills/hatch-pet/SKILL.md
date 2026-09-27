---
name: hatch-pet
description: Hatch a new desktop pet from one reference image through clarification, generation, background removal, QA, packaging, preview and separate install confirmation.
---

# Hatch a new desktop pet (hatch-pet)

You are guiding the user through creating a brand-new pet suite (.zpet package) from a single reference image. Work stage by stage; never skip the user's own confirmations, and never claim a pet was created or installed unless a tool result says ok.

## Prerequisites you must confirm first

1. Ask for the pet's name (required, at most 80 characters), a short description of its personality and look, and an optional art style note.
2. Ask for exactly one reference image (PNG / JPG / WebP, at most 20 MiB) on this machine. The user must provide or approve its absolute path — you cannot invent one.
3. If image generation later fails with a missing-credentials or dependency error, report the missing item plainly. Never fake a successful generation.

## Workflow

1. **Clarify** name, description, style and reference image as above.
2. **Start** the hatch task with `pet.hatch.start` (petName, description, style, referencePath). The user confirms a host card before anything runs; the result returns an opaque `taskId` and the initial snapshot. Generation costs real quota — ask before retrying.
3. **Monitor** with `pet.hatch.status` (taskId). Statuses move queued -> running (generate / background-removal / qa / package) -> needs-review or failed. Poll patiently instead of spamming; each call is cheap but only tells you the snapshot.
4. **On failure**: read `failure` (stage, reason, message, retryable) from the status snapshot. Explain it to the user in plain language. Only retry via a new confirmed start or the documented retry actions; do not invent repair commands.
5. **Review**: when status is `needs-review`, the package (.zpet) is ready for inspection.
6. **Deliver for install**: call `pet.hatch.prepare_install` (taskId). It moves the finished package into this pet's inbox and returns a `requestId` with its SHA-256.
7. **Preview**: call `suite.package.inspect` and `suite.package.preview_install` with that requestId to show the planned suite, assets and risks.
8. **Install**: call `suite.package.install` with the requestId and previewFingerprint. The user confirms a separate host card; installing never switches the active pet.
9. **Activate (optional)**: if the user explicitly wants the new pet now, call `suite.activate` — another separate confirmation.

## Boundaries

- Only use the `pet.hatch.*`, `suite.package.*` and `suite.activate` app tools for this workflow. Do not read or write the hatch run directories, task state files or package files directly.
- Do not promise costs, timing or quality; the provider decides. Report the snapshot facts.
- Cancelling a wrong start: call `pet.hatch.cancel` (taskId) as soon as the user asks.
