# Gallery UI Redesign Design

## Goal

Refactor the console gallery in `z-pet` into a minimal, image-first library that behaves more like a phone photo gallery than a backend asset manager.

## Scope

This redesign is UI-only.

- Keep the gallery inside the existing console `gallery` section.
- Keep the current upload persistence flow.
- Do not add backend integration.
- Do not add a real preview window.
- Do not add a real details panel.

## Approved Interaction Model

### Layout

- The main gallery view is a flat tiled grid.
- Images are the primary visual element.
- The page header stays lightweight and keeps only the title, item counts, and the primary upload action.
- User images and system images remain distinguishable, but the page should read as one continuous gallery rather than two heavy management shelves.

### Image Cards

- Each card is image-first.
- Metadata is secondary and visually quiet.
- Cards should feel simple and compact, with restrained borders and decoration.
- Clicking the image itself is inert for now.
- The UI should provide a subtle “coming soon” affordance for preview without making the card feel broken.

### Per-item Actions

- Every card gets a three-dots action button at the top right.
- The menu is the secondary action surface.
- The menu includes:
  - `查看详情` / details placeholder
  - `删除` for user-uploaded images only
  - room for future actions
- System images remain read-only and should not expose delete.

## Information Hierarchy

1. Image preview
2. Minimal identity/meta line
3. Overflow actions

The interface should avoid inline destructive buttons in the card body.

## Visual Direction

- Follow the repo’s existing restrained Apple-leaning design language from `docs/design/DESIGN.md`.
- Reuse current console tokens where possible.
- Borrow only the interaction logic from `qzq-web`, not its admin/table presentation and not its visual styling.

## Testing Expectations

- Gallery tests should lock in the flat grid structure and new per-card overflow trigger.
- Tests should verify that upload still works.
- Tests should verify user/system distinction.
- Tests should verify image click is inert.
- Tests should verify the new menu surface instead of the old inline delete button pattern.
