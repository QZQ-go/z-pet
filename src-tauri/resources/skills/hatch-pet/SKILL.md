---
name: hatch-pet
description: Hatch a new desktop pet from one reference image through optional source-character context review, role-aware interaction clarification, generation, background removal, QA, packaging, preview and separate install confirmation.
x-zpet-display-name-zh-CN: 创建桌宠
x-zpet-display-description-zh-CN: 从一张参考图生成桌宠，包含交互澄清、生成、抠图、质检、打包、预览和安装确认。
x-zpet-context-role: research-authoring-sidecar
x-zpet-context-runtime-import: unsupported
---

# Hatch a new desktop pet (hatch-pet)

You are guiding the user through creating a brand-new pet suite (.zpet package) from a single reference image. Work stage by stage; decide the character's interaction language before generation, never skip the user's own confirmations, and never claim a pet was created or installed unless a tool result says ok.

## Prerequisites you must confirm first

1. Ask for the pet's name (required, at most 80 characters), a short description of its personality and look, and an optional art style note.
2. Ask for exactly one reference image (PNG / JPG / WebP, at most 20 MiB) on this machine. The user must provide or approve its absolute path — you cannot invent one.
3. If the pet is based on an existing IP, named character or background story, explicitly load `$character-context` first. Separate the reviewed persona, lore and interaction profile; do not paste a long background story into the pet description. If that Skill is unavailable, present the same sections in the conversation and label them as a draft.
4. Before starting, clarify the interaction contract. Ask what the character should feel like when approached, what relationship or boundaries it has with the user, and which kinds of reactions are welcome or forbidden. Treat gender, body shape and the source IP as clues only; do not infer that a character should blush, accept head pats or act romantically.
5. Propose a compact interaction plan for the user to accept or edit:
   - upper-body click: an action that fits the character's role (for example, a greeting, observation, salute or mild annoyance);
   - lower-body click: another role-consistent action (for example, step aside, protest, warning or no reaction);
   - idle / free activity: a small autonomous behavior that reinforces the role;
   - AI reactions: the allowed meaning of happy, shy, thinking, working and action states, including any states that must never be used.
   Keep this plan visible in the conversation as a review checkpoint. Do not silently fill missing choices with romantic or submissive defaults.
6. If image generation later fails with a missing-credentials or dependency error, report the missing item plainly. Never fake a successful generation.

## Role-first interaction guidance

Use the character's role, temperament, relationship and source material to choose reactions. A high-cold or self-possessed character may acknowledge, inspect, warn, tease, ignore or object; a brisk or masculine character does not become shy merely because the user clicks the lower body. A warm character may welcome contact, but that still needs the user's approval. Avoid mapping anatomy to emotion.

Use this short review table before `pet_hatch_start`:

| Decision | Ask | Reject when |
| --- | --- | --- |
| Approach | How should the pet respond when the user initiates contact? | The proposal contradicts the stated temperament or relationship. |
| Upper-body click | What role-consistent response should this click mean? | It is an unexamined head-pat / affection shortcut. |
| Lower-body click | What role-consistent response should this click mean? | It assumes blushing, submission or flirtation without approval. |
| AI states | Which emotions or action states are allowed? | A state is used only because the character is female, cute or humanoid. |
| Boundaries | Which interactions must never appear? | The plan leaves a known uncomfortable behavior implicit. |

The plan can guide the name, description and style passed to the hatch task, and its routing decisions belong in the structured `interactionProfile` argument of `pet_hatch_start`: `relationship` (short summary), `upperBodyClick` / `lowerBodyClick` (one of `greet`, `observe`, `head-pat`, `shy`, `phone-call`, `angry`, `confused`, `smug`, `none`), `freeActivity` (a subset of `rest-phone`, `rest-tiptoe`, `rest-popsicle`, `rest-looking`), and `forbiddenStates` (a subset of `shy`, `star-eyes`, `singing`, `crying`, `angry`, `happy`, `sleepy`, `smug`, `confused`). Choose `head-pat` or `shy` only when the user explicitly picked them; a route that demands a state the same profile forbids is rejected. The profile is applied structurally: package action routes, the install preview (`suite_package_inspect` / `suite_package_preview_install` report `interactionOrigin` and `interactionRoutes`) and the task snapshot carry what was actually applied. Slots outside the vocabulary (a salute pose, custom animations) are still out of scope — report them as unsupported instead of promising them through description text.

## Workflow

1. **Clarify** name, description, style, reference image and the role-first interaction plan as above.
2. **Review and map the handoff** from the context packet. `zpet-character-context` version 1 is research and authoring evidence with no app parser, compiler or direct import. `pet_hatch_start` accepts the bounded `interactionProfile`, but not the packet, arbitrary persona or lore text. Pass only the approved name, description, style, reference image and interaction profile; keep persona / lore as review evidence and report them as manual follow-up. An unknown packet version, conflicting drafts or unresolved decisions must be reviewed before the affected handoff continues; `review.userConfirmed` cannot replace a host confirmation.
3. **Start** the hatch task with `pet_hatch_start` (petName, description, style, referencePath, and the accepted `interactionProfile` for the routing decisions). The user confirms a host card that shows the profile summary before anything runs; the result returns an opaque `taskId` and the initial snapshot. Generation costs real quota — ask before retrying.
4. **Monitor** with `pet_hatch_status` (taskId). Statuses move queued -> running (generate / background-removal / qa / package) -> needs-review or failed. Poll patiently instead of spamming; each call is cheap but only tells you the snapshot.
5. **On failure**: read `failure` (stage, reason, message, retryable) from the status snapshot. Explain it to the user in plain language. Only retry via a new confirmed start or the documented retry actions; do not invent repair commands.
6. **Review**: when status is `needs-review`, the package (.zpet) is ready for inspection. Compare the preview with the accepted role and interaction plan. Flag any blush, head-pat, flirtation or other default-looking reaction that conflicts with the plan. Verify routing structurally: the status snapshot's `interaction` and the install preview's `interactionOrigin` / `interactionRoutes` are the proof that allowed or forbidden routes were applied — never infer it from the prompt text alone.
7. **Deliver for install**: call `pet_hatch_prepare_install` (taskId). It moves the finished package into this pet's inbox and returns a `requestId` with its SHA-256.
8. **Preview**: call `suite_package_inspect` and `suite_package_preview_install` with that requestId to show the planned suite, assets, interaction routes (`interactionRoutes` with their `interactionOrigin`) and risks. The install host card repeats the actual routes before the user confirms.
9. **Install**: call `suite_package_install` with the requestId and previewFingerprint. The user confirms a separate host card; installing never switches the active pet.
10. **Activate (optional)**: if the user explicitly wants the new pet now, call `suite_activate` — another separate confirmation.

## Boundaries

- Only use the `pet_hatch_*`, `suite_package_*` and `suite_activate` app tools for this workflow. Do not read or write the hatch run directories, task state files or package files directly.
- Do not promise costs, timing or quality; the provider decides. Report the snapshot facts.
- Cancelling a wrong start: call `pet_hatch_cancel` (taskId) as soon as the user asks.
- Keep the role and boundary summary in the conversation or context review; do not invent a private file format or direct filesystem write to make the current tools appear more capable. A context packet is evidence for review until the package / install preview proves that a field was carried through.
- Never claim that Hatch embedded persona or lore merely because the Agent researched it or passed a description. The current handoff is structurally authoritative only for `interactionProfile`.
- Do not include `character-context.json` in `.zpet`, pass it to runtime APIs or write it into the pet's private workspace to imply support. Persona and lore may enter the app only through their existing editing/package schemas and trust review; no automatic sidecar integration is scheduled.
- Routing vocabulary is bounded to the existing slot set. If the user needs a reaction outside it (a salute pose, custom animation, novel expression), say the current profile cannot express it and record it as a review constraint instead of promising a binding.
