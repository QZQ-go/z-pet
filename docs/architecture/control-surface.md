# Control Surface Boundary

## Responsibility

The Control Surface owns how users and host-level interactions send instructions into the pet system.

It includes present and future control entry points such as:

- the right-click context menu
- future menu bar actions
- future management panel flows
- preference-related user actions
- host or system-level commands that should affect pet behavior

Its job is not to decide pet behavior internally. Its job is to turn user or host intent into explicit commands for the runtime and supporting services.

## Why This Module Exists

Current control behavior is still largely embedded in `src/pet-app.ts`. That is acceptable for early prototyping, but it does not scale once the project gains more entry points.

Current relevant files:

- `src/pet-app.ts`
- `src/pet-window.ts`
- `src/pet-preferences.ts`

The architecture should separate control concerns from pet behavior concerns so that adding a menu bar or management panel does not require rewriting core runtime logic.

## What the Control Surface Owns

### User Interaction Entry Points

The control surface owns the presentation and handling of interactions such as:

- opening and closing context menus
- dispatching menu actions
- exposing preference actions
- entering future management flows
- mediating system-level triggers into app commands

### Command Translation

The control surface should translate raw user intent into explicit app commands. For example:

- user clicks “switch to working”
- user saves a preference change
- user chooses a pet asset pack
- future management panel changes a runtime rule

The control surface should translate those actions into a stable call or message into the runtime or another dedicated service.

### Preference Entry and Application

Preference-related flows belong here at the UX level. The control surface decides when a user may edit or apply a preference. A lower-level persistence module may still perform the actual save/load work.

## What the Control Surface Does Not Own

The control surface should not own:

- the pet's internal behavior rules
- animation policy
- runtime timing rules
- direct AI provider communication
- image transition semantics beyond choosing a high-level command

It can request those outcomes, but it should not implement them.

## Current Code Mapping

### `src/pet-app.ts`

This is the current control center for much of the app. It handles menu behavior, window interaction coordination, and some preference wiring. It is the main file that should eventually be decomposed.

### `src/pet-window.ts`

This file wraps window-level integration points. It belongs close to the control surface because window operations are part of host interaction, not pet behavior semantics.

### `src/pet-preferences.ts`

This file is currently a small persistence-focused module. In the future architecture, it supports the control surface, but should not itself become the owner of interaction workflows.

## Communication Rule

The control surface should communicate with the Pet Runtime through explicit commands or messages rather than through shared ad hoc DOM logic.

Examples of good boundaries:

- `dispatchCommand({ type: 'set-mode', mode: 'working' })`
- `dispatchCommand({ type: 'resume-idle', strategy: 'randomized' })`
- `dispatchCommand({ type: 'play-action', action: 'flip' })`

The exact mechanism can be a function call, event bus, command dispatcher, or typed message channel. What matters is that the control layer expresses intent and the runtime owns interpretation.

## Future Direction

As the project grows, the control surface should be able to add new shells without changing the runtime contract:

- a richer right-click menu
- a menu bar integration
- a management panel
- automation or scripting entry points

That flexibility is the main reason to keep this boundary clean now.
