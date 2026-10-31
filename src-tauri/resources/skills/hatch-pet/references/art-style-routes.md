# Art style routes

Read this reference when the user names an art style, asks for a look other than the default, or a review has to judge whether delivered frames belong to the requested style.

## Routing rule

Every suite belongs to exactly one archived style route. A route fixes the style layer — head ratio, line weight and colour, shading language, saturation, crop, expression scale — and never the action list.

- The user names a style (Q版, 表情包质感, 像素, 厚涂 and so on): use the archived route for it and say which route you used.
- The user names no style: use the default route `q-chibi-cel` and say so once. It is the default because delivered suites prove it, not because it is the only legal style.
- One suite, one route. Never mix routes inside a suite.
- Different suites may, and normally should, use different routes. "It does not match the pets already installed" is not a defect; "it does not match its own route" is.
- A requested style with no archived route: do not silently fall back to the default. Either archive it as a `candidate` route first, or tell the user the route does not exist yet and keep the run explicitly experimental.

## Archived routes (snapshot v3)

| Route | Status | Fingerprint | Delivered suites |
| --- | --- | --- | --- |
| `q-chibi-cel` | validated | 2–2.5 head chibi; uniform dark heavy outline pressed toward the character's own colour, same weight as the interior separation lines; semi-cel shading, hard shadow base plus soft airbrushed highlight; layered eye highlights and thickened lashes; mid-high saturation; full body, centred | Q版流萤 (36 frames / 13 groups), Q版甘雨 (34 frames / 13 groups) |
| `sticker-emote` | candidate | Official emote-sticker look: thick dark-brown outline (~3% of head width), a wide opaque white sticker margin outside it (~6%), low-saturation pastel laid down mostly flat, plain oval irises with a single small highlight; the emote reference is half-body, so legs and shoes must come from the same character's official full-body art | none yet (5 candidate frames, 2026-10-31) |

Only delivered suites count as proof. A suite still in progress, in rework or unaccepted does not count, and must not be named as an example or reused as a style anchor.

## The model is part of the route

The same master lands on different looks depending on the executor. Measured on `sticker-emote` (2026-10-31): `nano-banana-2.1` produced a soft digital-chibi reading — thin even line, jelly gradients, glossy multi-layer eyes — while `gpt-image-2.5` produced the hand-drawn sticker reading. Do not switch models mid-suite, and when a route names a model, treat it as part of the route rather than an interchangeable backend. A first-round line-weight or "not official enough" complaint is usually this, not the prompt.

## Keying is route-specific

Do not carry one route's keying rule into another. In `q-chibi-cel` the ban covers a *soft white glow* outside the outline, which mixes into the chroma key and leaves a halo; a solid, deliberately drawn white sticker border is the opposite case. Measured on `sticker-emote` (two samples, 2026-10-31): the opaque border acts as its own matte, the keyed silhouette carried no green fringe at all, and the alpha split was clean. When a route forbids an outline style, state which kind it forbids.

## Reference images

- A reference image supplies the character only: face, hair, outfit, palette, props.
- The route master supplies the style. A prompt that lets the reference image's own style win silently replaces the route with whatever the last picture looked like.
- Never pass another character's delivered suite frames as a proportion or style reference. It drags the previous look forward and is the main source of pets that all look alike.
- Allowed style anchors: the same character's official chibi art, official key art, or a neutral proportion sheet.
- A route may need more than one reference in a fixed order — `sticker-emote` takes the same character's official full-body art first and the official emote sticker second. That order carries meaning, so never reorder or swap in another image, and never ask for a full body from a half-body emote sheet alone.

## Gate for adding a route

A new route needs all seven, otherwise it stays `candidate`: a fingerprint detailed enough to tell two routes apart, a copyable prompt master, a reference-image rule, keying fit (chroma or semantic, colour-key conflicts, halo risk), an acceptance checklist, the execution model with its measured comparison, and a status with date plus the suites that proved it.

## Source of truth

The authoring toolchain owns the registry and the masters (`z-pet-tool`, `prompts/styles/`). This file is a snapshot of the routing rules and fingerprints for in-app use. When a master changes, update this snapshot and bump the version in the heading; on conflict the toolchain registry wins.
