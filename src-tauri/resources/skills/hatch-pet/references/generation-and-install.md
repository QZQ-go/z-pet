# Generation, review and install

Use this reference only when the user asks to create or deliver a package.

## Confirm and start

Collect a pet name (at most 80 characters), short personality/look description, a style note naming the accepted art-style route (see `references/art-style-routes.md`) and exactly one approved local PNG/JPG/WebP reference image (at most 20 MiB). The user must provide or approve its absolute path; never invent one. Prefer a full-body reference with complete proportions and a clean background; with a half-body image the lower half is left for the model to infer, and the result is less predictable. If the pet is based on an existing character, read `references/character-context.md` and keep reviewed persona/lore separate from the description. Before every start, read `references/interaction-design.md` and get the role-first interaction plan accepted.

Style route guardrail: every suite belongs to exactly one archived style route from `references/art-style-routes.md`, and `q-chibi-cel` is the archived default, so a plain Q版 request needs no extra choice. A 3D, semi-realistic or otherwise unarchived look is not a defect by itself: it simply has no route yet. When the approved reference or the style note asks for one, say so before starting, call it an unarchived style, and either archive it as a `candidate` route first or run it as an explicit style-isolated experiment the user accepted. Never mix routes inside one suite, and never let the reference image's own style override the accepted route.

Start with `pet_hatch_start` using `petName`, description, style, `referencePath` and the accepted bounded `interactionProfile`. The host confirmation card shows the profile summary before anything runs. A successful start returns an opaque `taskId` and snapshot; it is not proof of generation or installation. Generation consumes provider quota, so a retry needs a new accepted start. Missing credentials or dependency errors must be reported plainly.

## Monitor and review

Poll `pet_hatch_status` patiently until `needs-review` or `failed`; statuses progress queued -> running (generate/background-removal/qa/package) -> review or failure. Report failure stage, reason, message and retryability, and use only documented retry actions. Cancel promptly with `pet_hatch_cancel(taskId)` when the user asks. Do not promise timing, cost or quality.

At `needs-review`, compare the package preview with the accepted role and interaction plan. Flag blush, head-pat, flirtation or other default reactions that conflict with it. Also flag frames that drift off the suite's accepted route — head ratio, line weight, shading language or crop changing between slots — and frames that quietly kept the reference image's style instead of the route's; passing QA per frame does not excuse a style mismatch. Verify actual `interaction`, `interactionOrigin` and `interactionRoutes` from the status and install preview, not from prompt prose. `pet_hatch_prepare_install(taskId)` delivers the finished package to the inbox and returns its `requestId` and SHA-256.

## Install and activate

`suite_package_install` for the delivered `requestId` submits the app-owned install job and installs the package as a NEW suite; there is no fingerprint and no final confirmation card. It never switches the active pet. The app validates, imports persona and lore under the one shared content policy and writes the suite in the background, so report a completed install only when the result `status` is `committed`. A `pending` result means the app accepted the job and is still installing: keep its `operationId`, do not resubmit with a changed payload, and check later. A `failed` result carries the reason and changes nothing.

`suite_package_inspect` and `suite_package_preview_install` stay available as an optional read-only summary (name, assets, interaction routes, risks). They are information for the user, not an approval gate, and skipping them never blocks an install. `suite_activate` is optional and still requires its own explicit confirmation.

The character-context packet remains research evidence. Hatch does not automatically embed persona or lore; those use their existing editor/package schemas and the shared package content policy. A visually complete package or successful generation does not prove those fields were saved.

Use only typed `pet_hatch_*`, `suite_package_*` and `suite_activate` tools. Never read or write hatch run directories, task state or package files directly. Keep the review evidence in conversation or authoring files; it cannot authorize direct app-private writes or sidecar import.
