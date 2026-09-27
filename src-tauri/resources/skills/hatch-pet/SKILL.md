---
name: hatch-pet
description: Hatch a new desktop pet from one reference image through role-aware interaction clarification, generation, background removal, QA, packaging, preview and separate install confirmation.
---

# Hatch a new desktop pet (hatch-pet)

You are guiding the user through creating a brand-new pet suite (.zpet package) from a single reference image. Work stage by stage; decide the character's interaction language before generation, never skip the user's own confirmations, and never claim a pet was created or installed unless a tool result says ok.

## Prerequisites you must confirm first

1. Ask for the pet's name (required, at most 80 characters), a short description of its personality and look, and an optional art style note.
2. Ask for exactly one reference image (PNG / JPG / WebP, at most 20 MiB) on this machine. The user must provide or approve its absolute path — you cannot invent one.
3. Before starting, clarify the interaction contract. Ask what the character should feel like when approached, what relationship or boundaries it has with the user, and which kinds of reactions are welcome or forbidden. Treat gender, body shape and the source IP as clues only; do not infer that a character should blush, accept head pats or act romantically.
4. Propose a compact interaction plan for the user to accept or edit:
   - upper-body click: an action that fits the character's role (for example, a greeting, observation, salute or mild annoyance);
   - lower-body click: another role-consistent action (for example, step aside, protest, warning or no reaction);
   - idle / free activity: a small autonomous behavior that reinforces the role;
   - AI reactions: the allowed meaning of happy, shy, thinking, working and action states, including any states that must never be used.
   Keep this plan visible in the conversation as a review checkpoint. Do not silently fill missing choices with romantic or submissive defaults.
5. If image generation later fails with a missing-credentials or dependency error, report the missing item plainly. Never fake a successful generation.

## Role-first interaction guidance

Use the character's role, temperament, relationship and source material to choose reactions. A high-cold or self-possessed character may acknowledge, inspect, warn, tease, ignore or object; a brisk or masculine character does not become shy merely because the user clicks the lower body. A warm character may welcome contact, but that still needs the user's approval. Avoid mapping anatomy to emotion.

Use this short review table before `pet.hatch.start`:

| Decision | Ask | Reject when |
| --- | --- | --- |
| Approach | How should the pet respond when the user initiates contact? | The proposal contradicts the stated temperament or relationship. |
| Upper-body click | What role-consistent response should this click mean? | It is an unexamined head-pat / affection shortcut. |
| Lower-body click | What role-consistent response should this click mean? | It assumes blushing, submission or flirtation without approval. |
| AI states | Which emotions or action states are allowed? | A state is used only because the character is female, cute or humanoid. |
| Boundaries | Which interactions must never appear? | The plan leaves a known uncomfortable behavior implicit. |

The plan can guide the name, description and style passed to the hatch task, and it must be used during review. The current typed hatch contract does not accept a structured interaction profile, click-route map or slot override: `pet.hatch.start` accepts only `petName`, `description`, `style` and `referencePath`. Therefore do not claim that a role decision changed runtime bindings or removed a default slot. If the user requires exact click routes or a different slot profile, explain this limitation and stop before starting until they accept the current profile or a later contract extension is available.

## Workflow

1. **Clarify** name, description, style, reference image and the role-first interaction plan as above.
2. **Start** the hatch task with `pet.hatch.start` (petName, description, style, referencePath). Put the accepted role and boundary summary into the description/style only where it is useful to the current generator, without implying that it is a structured runtime profile. The user confirms a host card before anything runs; the result returns an opaque `taskId` and the initial snapshot. Generation costs real quota — ask before retrying.
3. **Monitor** with `pet.hatch.status` (taskId). Statuses move queued -> running (generate / background-removal / qa / package) -> needs-review or failed. Poll patiently instead of spamming; each call is cheap but only tells you the snapshot.
4. **On failure**: read `failure` (stage, reason, message, retryable) from the status snapshot. Explain it to the user in plain language. Only retry via a new confirmed start or the documented retry actions; do not invent repair commands.
5. **Review**: when status is `needs-review`, the package (.zpet) is ready for inspection. Compare the preview with the accepted role and interaction plan. Flag any blush, head-pat, flirtation or other default-looking reaction that conflicts with the plan. A visual review cannot prove that click routing changed when the current typed contract did not carry a route override.
6. **Deliver for install**: call `pet.hatch.prepare_install` (taskId). It moves the finished package into this pet's inbox and returns a `requestId` with its SHA-256.
7. **Preview**: call `suite.package.inspect` and `suite.package.preview_install` with that requestId to show the planned suite, assets and risks.
8. **Install**: call `suite.package.install` with the requestId and previewFingerprint. The user confirms a separate host card; installing never switches the active pet.
9. **Activate (optional)**: if the user explicitly wants the new pet now, call `suite.activate` — another separate confirmation.

## Boundaries

- Only use the `pet.hatch.*`, `suite.package.*` and `suite.activate` app tools for this workflow. Do not read or write the hatch run directories, task state files or package files directly.
- Do not promise costs, timing or quality; the provider decides. Report the snapshot facts.
- Cancelling a wrong start: call `pet.hatch.cancel` (taskId) as soon as the user asks.
- Keep the role and boundary summary in the conversation or task review; do not invent a private file format or direct filesystem write to make the current tools appear more capable.
- If exact interaction routing is a requirement, leave the task at clarification and report that the current `pet.hatch.start` contract needs a structured interaction profile before generation can honor it.
