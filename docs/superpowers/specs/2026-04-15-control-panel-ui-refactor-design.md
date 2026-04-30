# Control Panel UI Refactor Design

## Background

The current control panel in this project refers to the standalone Settings window opened from the menu, not the right-click menu itself. In code, this surface is primarily implemented in `src/pet-console-app.ts`, with shared structural and visual primitives in `src/styles.css`, and its role is defined in `docs/architecture/state/control-surface.md`.

Today the panel follows a Cursor-inspired language: warm light surfaces, soft borders, card grouping, and a relatively dense multi-panel console layout. That direction made the first version approachable, but it also leaves the surface carrying too much information at once. The next iteration should become more minimal, calmer, and easier to extend without turning into another dense dashboard.

This redesign therefore shifts the control panel toward an Apple-leaning interface language: less chrome, stronger hierarchy, more whitespace, clearer grouping, and stricter restraint around emphasis. The goal is not to imitate Apple marketing pages literally, nor to force the control panel into a dark showcase aesthetic. The goal is to make the interface itself step back so the user can quickly understand current pet state and make focused changes with minimal cognitive load.

## Goals

- Reduce information density in the standalone control panel.
- Make the control panel feel calmer, more premium, and more legible.
- Create a structure that can absorb future modules without devolving back into a card wall.
- Preserve the control surface boundary: this layer expresses user intent and configuration, not runtime orchestration logic.
- Keep the panel as a practical settings surface rather than a decorative landing page.

## Non-Goals

- Redesigning the pet card itself in the main window.
- Redesigning the right-click context menu.
- Changing control-surface responsibilities or moving business logic into the UI layer.
- Replacing the project with a literal Apple black/white product-showcase aesthetic.

## Design Direction

The approved direction is **Apple-leaning**.

In practice this means:

- visual reduction over decorative warmth
- stronger hierarchy through type, spacing, and content ordering
- fewer visible borders and less container noise
- one clear primary action style, with quieter secondary actions
- more breathing room between functional groups

However, this redesign should still remain a light settings experience. It should not become a dark cinematic product site, and it should not discard usability in favor of visual imitation.

## Information Architecture

The control panel should move from a high-density console/workbench layout to a **single main content flow with lightweight section navigation**.

### High-Level Structure

The window consists of two layers:

1. **Lightweight side navigation**
   - Narrow, quiet, and structural rather than visually dominant.
   - Only responsible for jumping between major sections.
   - Should not read like a tool-heavy IDE sidebar.

2. **Single-column main content area**
   - The primary reading and interaction surface.
   - Organized as a vertical sequence of focused sections.
   - Each section should present status first, actions second, details third.

This is the core architectural decision for extensibility. Future capabilities should be added as new sections in the content flow rather than as new dashboard cards competing for equal priority.

## Section Model

The redesigned panel keeps the existing conceptual areas but reorganizes how they are presented.

### 1. Overview

The first section is a summary, not a dumping ground for controls.

It should answer:

- what state the pet is currently in
- whether defaults are being used or overridden
- whether assets have been customized
- whether key rhythm or divider settings deviate from defaults

It should also provide the most important entry points into the rest of the panel.

The Overview should feel like a calm status summary with one or two key next actions, not a grid of equally loud metrics.

### 2. Assets

This section should focus on image/resource overrides.

It should prioritize:

- current override status
- preview or recognizable listing of configured assets
- restore-default actions
- clear framing around what is customized versus inherited

The section should avoid presenting every asset control at the same visual weight by default. Lower-frequency detail can live behind expansion or a secondary detail layer.

### 3. Rhythm

This section should hold the rest-cycle and tempo-related settings.

It should prioritize:

- current active rhythm summary
- the few settings a user is most likely to change
- concise explanatory text for meaning and effect

If the current implementation exposes many related parameters, the redesign should distinguish between:

- primary adjustments shown immediately
- advanced adjustments shown only when expanded

### 4. Divider / Advanced

This area should be visually and conceptually demoted from the primary path.

Divider settings and other technical or low-frequency controls should live in a clearly secondary section. This reduces cognitive load on first read while still preserving access for power users.

If future technical controls are added, they should default into this advanced tier unless there is a strong reason to elevate them.

## Presentation Rules

Each section should follow the same internal reading order:

1. **Section title and one-line purpose**
2. **Current state summary**
3. **Primary action(s)**
4. **Detailed controls**
5. **Advanced or destructive actions**

This consistency is more important than any specific visual flourish. The user should be able to predict where to look in every section.

## Progressive Disclosure

Progressive disclosure is a first-class interaction rule in this redesign.

The control panel should no longer try to show every option at once. Instead:

- default view shows summary and primary controls
- secondary detail is revealed only when relevant
- low-frequency or expert-level settings are collapsed by default
- destructive actions are visually separated and quieter until needed

This is the main mechanism that keeps the interface minimal while preserving extensibility.

## Visual Language

The visual system should become more restrained and more structural.

### Atmosphere

- light, quiet, and premium
- less warm-editorial than Cursor
- more neutral and reduced
- interface chrome should recede behind content

### Surfaces

- use light gray and near-white surfaces as the primary canvas
- reduce the number of nested panels and visible section boxes
- use tonal separation and whitespace before adding borders
- reserve stronger containers for places that truly need grouping

### Borders and Shadows

- borders should be sparse and subtle
- heavy card framing should be removed
- shadows should be rare, soft, and mostly reserved for elevated or modal moments
- most hierarchy should come from spacing and type, not stacked visual treatments

### Accent Usage

- use a single primary accent for interactive emphasis
- avoid multiple competing accent colors within the panel
- only important interactive elements should receive accent treatment

## Typography

Typography should do more of the hierarchy work than it does today.

The design should move toward:

- stronger section titles
- cleaner contrast between heading, body, and metadata levels
- concise microcopy with less descriptive clutter
- enough whitespace around titles and summaries to create rhythm

The panel does not need oversized marketing typography, but it does need clearer vertical hierarchy so users can scan without reading every control label.

## Navigation Behavior

The sidebar remains, but its role changes.

It should:

- act as a lightweight locator for major sections
- use quiet styling and minimal visual weight
- avoid feeling like a persistent tool shelf full of actions

It should not:

- carry dense metadata
- compete visually with the main content area
- become the primary storytelling surface

## Component Strategy

The redesign should favor **sections as the primary extension unit**, not cards.

This means:

- new future capabilities should become new sections or subsection groups
- reusable internal patterns should be things like summary rows, field groups, action rows, and collapsible advanced blocks
- the interface should avoid solving every addition by introducing another standalone card

This principle is important for long-term maintainability. Card proliferation is one of the fastest ways to reintroduce the current density problem.

## Interaction Principles

- Keep hover and motion subtle.
- Use one obvious primary action style.
- Secondary actions should be visually quieter than primary actions.
- Dangerous or reset actions should be separated from routine controls.
- Inputs and controls should feel calm and system-like rather than tool-heavy.

## Content Principles

The wording inside the panel should be simplified alongside the layout.

- Prefer short labels over explanatory paragraphs.
- Use summary copy to explain state, not to restate control labels.
- Avoid duplicate wording between headings, helper text, and buttons.
- Put explanation where decisions happen, not everywhere.

Minimalism here must come from both layout and language. If copy remains verbose, the new layout will still feel crowded.

## Responsive and Expansion Considerations

The structure should remain valid if the panel grows in either direction:

- **More modules in the future:** add sections without breaking the visual system.
- **Narrower widths:** preserve a readable single-column flow rather than compressing many columns.
- **More advanced settings:** place them behind disclosure rather than widening the primary view.

The design should optimize for clarity under growth, not just for a polished static mockup.

## Implementation Constraints

When translated into code, the redesign should continue to respect the current module boundaries:

- `src/pet-console-app.ts` remains the primary standalone control panel surface.
- `src/styles.css` remains the shared styling layer unless a more focused split is introduced deliberately.
- `src/pet-stage.ts` and the main pet window should not be implicitly redesigned as part of this effort.
- The control panel should continue to reflect preferences/configuration state rather than owning scheduling logic.

## Success Criteria

The redesign is successful if the resulting panel:

- feels noticeably calmer and less crowded on first open
- makes current status easier to understand before editing controls
- supports existing functional sections without equalizing all of them visually
- gives future features a clear place to live
- looks intentionally minimal rather than simply empty

## Summary

This redesign replaces the current soft-but-dense control console with a more reduced, Apple-leaning settings surface. The key move is not only visual restyling, but structural simplification: a quiet sidebar, a single-column content flow, summary-first sections, and progressive disclosure for lower-frequency controls. That combination creates the minimalism the user wants while preserving room for future growth.
