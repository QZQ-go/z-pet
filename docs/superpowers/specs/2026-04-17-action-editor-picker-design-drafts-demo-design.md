# Action Editor Picker Design Drafts Demo Design

## Background

The approved product direction for the action editor asset picker is to replace the current heavy gallery jump with a lightweight image-selection panel. Before implementing that UI in the real action editor flow, the project needs a dedicated review surface where multiple visual directions can be compared side by side and selected deliberately.

The user explicitly asked for a demo webpage that shows several art-direction drafts first, so this work is not the picker implementation itself. It is a temporary internal review page used to inspect and choose a visual direction.

## Goal

- Add a standalone in-repo demo page for reviewing multiple picker UI drafts.
- Present three clearly differentiated visual directions for the same lightweight picker concept.
- Keep the drafts comparable by holding the interaction skeleton constant and varying only the visual treatment.
- Make the page easy to open locally without wiring it into the production console flow.

## Non-Goals

- Implementing the real action editor picker behavior in the production console flow.
- Changing the existing `view=console` or `view=gallery-preview` experiences.
- Adding real search semantics, persistence, or slot-apply logic.
- Creating a permanent design system playground for unrelated future work.
- Introducing a new Tauri window or a new persistent navigation entry.

## Approved Product Direction

The approved direction is:

- add a temporary standalone review page via a dedicated `view` route
- use that page to show three picker design drafts side by side
- keep all drafts based on the same lightweight picker structure
- treat the page as an internal evaluation surface rather than shipping UI

The intended use flow is:

1. A developer opens the app with `?view=design-drafts`.
2. The page renders a lightweight review shell.
3. The shell presents three alternative picker treatments using the same sample image set.
4. The reviewer compares tone, hierarchy, density, and selection cues.
5. One direction is chosen and later carried into the real picker implementation.

## Page Architecture

### 1. Standalone View Routing

The page should follow the repo’s existing lightweight view-routing pattern in `src/main.ts`.

It should mount through a dedicated route such as:

- `?view=design-drafts`

This keeps the review surface isolated from the main pet app and from the console window, while still living inside the real project runtime and stylesheet environment.

### 2. Single Purpose Review Surface

The page should do exactly one thing: compare design directions for the lightweight action editor picker.

It should not behave like a documentation page, admin page, or settings page. The shell should remain visually quiet and give most of the attention to the three draft panels.

### 3. Shared Draft Skeleton

All three drafts should share the same picker anatomy so the comparison stays fair:

- compact floating panel container
- search input row
- scrollable thumbnail grid
- selected item cue
- minimal helper copy

This page is for comparing visual language, not interaction complexity. The drafts should not diverge into different information architectures.

## Draft Set

### Draft A — Apple Quiet

This draft should be the most restrained and closest to the current control-panel language.

Characteristics:

- soft light surface
- minimal border treatment
- very quiet chrome
- gentle spacing and compact typography
- low-contrast but still readable selection state

This direction is meant to answer: can the picker feel native, calm, and almost invisible inside the current product language?

### Draft B — Floating Glass

This draft should lean more into translucent floating utility-panel energy.

Characteristics:

- stronger glass or blur treatment
- more obvious elevated floating-panel feel
- slightly richer contrast between background and card surfaces
- more visibly layered thumbnail presentation

This direction is meant to answer: does a more expressive floating panel make the picker feel lighter and more desktop-like without becoming noisy?

### Draft C — Soft Utility

This draft should prioritize usability cues and clarity over quietness.

Characteristics:

- stronger structure around search and grid framing
- clearer selected state
- slightly more explicit hierarchy and affordance cues
- still lightweight, but more operational than decorative

This direction is meant to answer: if the picker needs to be immediately understandable, how much structure can be added before it feels heavy?

## Content Model

The page should use one shared sample data set for all drafts.

The sample set should be image-first and stable across all three panels so reviewers are comparing style, not content differences. For this design review phase, using existing bundled or mock image sources is acceptable as long as the sample count is enough to show grid density and scrolling behavior.

The page should not depend on future name metadata being implemented. If search input needs text, it can remain visual-only or filter against lightweight demo labels that exist only inside the review page.

## Layout Design

### Page Shell

The review page should contain:

- a compact page title
- one short explanatory paragraph
- a three-column comparison area on desktop
- graceful stacking on narrower widths

The shell should feel like an internal design review board, not a final user-facing product page.

### Draft Column Structure

Each draft column should include:

- draft title
- one-line design intention
- one live picker mockup

The explanatory text must stay short and secondary. The picker itself is the primary artifact.

## Interaction Model

The page does not need full production logic, but it should feel inspectable rather than static.

Expected demo interactions:

- search input can receive focus
- thumbnail cards can show hover and selected states
- one card may be preselected by default
- the panel can demonstrate scrollable content if needed

The page does not need to:

- write preferences
- apply assets to live pet slots
- launch the full gallery
- preserve state across reloads

## Visual Direction

The review page should follow the repo’s existing Apple-leaning design language from `docs/design/DESIGN.md`, but the three drafts should still feel meaningfully different.

The comparison should vary these axes deliberately:

- translucency versus solidity
- quietness versus affordance clarity
- card density
- contrast of selection cues
- panel framing strength

The page itself should remain neutral enough that it does not overpower any single draft.

## File Boundaries

The minimal expected implementation surface is:

- `src/main.ts` for adding the new view route
- a new dedicated mount file for the design-drafts page
- `src/styles.css` for the page shell and the three draft treatments
- new tests for route mounting and draft rendering

The design intentionally keeps the work isolated from the production console flow so future picker implementation can proceed separately after the visual direction is chosen.

## Testing Expectations

The implementation should be considered correct only if the following behavior is covered:

1. `?view=design-drafts` mounts the new review page instead of the main pet app.
2. The page renders all three approved draft variants.
3. Each draft shows the shared picker skeleton: search row, thumbnail grid, and a visible selected-state treatment.
4. The page does not accidentally render console navigation or production gallery layout.
5. The demo remains visually reviewable under the shared stylesheet without relying on hidden production state.

## Minimal Change Surface

This design is intentionally narrow. The minimal implementation surface should stay focused on the standalone review page and avoid touching real action editor picker behavior.

## Summary

This design adds a temporary standalone review page for choosing the visual direction of the future action editor picker. It keeps the page isolated, compares three approved draft treatments on one shared skeleton, and gives the project a clean way to evaluate style before implementation begins in the real console flow.
