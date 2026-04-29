# Action Editor Library-Only Replacement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the desktop pet action editor’s direct local-upload asset override flow with a slot-aware image-library selection flow, while restyling the primary action to match the current console button language.

**Architecture:** Keep the change concentrated in the standalone console surface. `src/pet-console-app.ts` should own the temporary UI state for “which slot is currently choosing from the library”, the gallery should gain a action-editor-aware apply mode, and persistence should continue to write only through `preferences.appearanceSources[slot]`. Styling stays in `src/styles.css`, and the contract is locked by `src/pet-console-app.test.ts` plus any CSS assertions needed in `src/styles.test.ts`.

**Tech Stack:** Vanilla TypeScript, DOM event wiring, localStorage-backed preferences, Vitest, CSS

---

## File Map

- `src/pet-console-app.ts`
  - Remove the action editor detail file-input flow.
  - Add slot-aware library-selection state and event wiring.
  - Upgrade the gallery from browse-only to “browse + apply to current slot”.
- `src/pet-console-app.test.ts`
  - Replace the old action editor upload assertions.
  - Add tests for slot-aware library apply, copy changes, and failure behavior.
- `src/styles.css`
  - Adjust action-editor-detail button/layout styling for the new primary CTA and any selection-mode copy.
  - Add any lightweight selection-mode framing needed in the gallery.
- `src/styles.test.ts`
  - Lock the CSS contract if new selectors or updated button treatments are introduced.

### Task 1: Replace the old action editor upload contract with failing tests

**Files:**
- Modify: `src/pet-console-app.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Rewrite the action editor action-group test so it no longer depends on `data-settings-input`**

Replace the current upload-based test near the existing `persists image, duration, and action type edits for an action group` coverage with assertions shaped like this:

```ts
root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
root.querySelector<HTMLElement>('[data-action-editor-open-group="free-activity"]')?.click();

const actionGroup = root.querySelector<HTMLDetailsElement>('[data-action-editor-action-group="rest-phone"]');
const chooseButton = root.querySelector<HTMLButtonElement>('[data-action-editor-choose-library="rest-phone"]');

expect(root.querySelector('[data-settings-input="rest-phone"]')).toBeNull();
expect(chooseButton?.textContent).toContain('从图片库选择');
```

Also keep the duration and action-type assertions, because those controls must continue to persist independently of the image-selection refactor.

- [ ] **Step 2: Add a failing test for slot-aware library apply**

Add a new test that opens a action editor action group, enters library mode from a known slot, clicks a library apply action, and asserts the chosen image writes to the correct slot:

```ts
savePetPreferences(storage, {
  petScale: 1,
  restConfig: DEFAULT_PET_REST_CONFIG,
  appearanceSources: {},
  actionEditorActionGroupSettings: {},
  galleryItems: [
    { id: 'gallery-1', name: 'Quiet idle', src: 'data:image/png;base64,gallery-idle' },
  ],
  dividerPercent: 50,
});

root.querySelector<HTMLElement>('[data-console-nav="assets"]')?.click();
root.querySelector<HTMLElement>('[data-action-editor-open-group="free-activity"]')?.click();
root.querySelector<HTMLButtonElement>('[data-action-editor-choose-library="rest-phone"]')?.click();

expect(root.querySelector('[data-console-panel="gallery"]')).not.toBeNull();
expect(root.querySelector('[data-gallery-selection-slot]')?.textContent).toContain('rest-phone');

root.querySelector<HTMLButtonElement>('[data-gallery-apply="gallery-1"]')?.click();

expect(loadPetPreferences(storage).appearanceSources['rest-phone']).toBe('data:image/png;base64,gallery-idle');
```

- [ ] **Step 3: Add a failing test for system-gallery apply and failure safety**

Cover both of these cases:

```ts
// System item applies back into the active slot.
root.querySelector<HTMLButtonElement>('[data-gallery-apply="idle"]')?.click();
expect(loadPetPreferences(storage).appearanceSources['rest-phone']).toBe('/idle.webp');

// Missing/invalid apply target leaves state untouched.
const before = loadPetPreferences(storage).appearanceSources['rest-phone'];
root.querySelector<HTMLButtonElement>('[data-gallery-apply="missing-item"]')?.click();
expect(loadPetPreferences(storage).appearanceSources['rest-phone']).toBe(before);
expect(root.querySelector('[data-gallery-feedback]')?.textContent).toContain('应用失败');
```

If the UI does not expose a clickable missing-item action naturally, simulate the failure through the new helper or event path you add in Task 2.

- [ ] **Step 4: Run the focused action editor/gallery tests and confirm they fail for the right reason**

Run: `npx vitest run src/pet-console-app.test.ts -t "action editor|gallery"`

Expected: FAIL because the current implementation still renders `导入图片`, exposes `data-settings-input`, and has no slot-aware gallery apply path.

### Task 2: Refactor `src/pet-console-app.ts` to route action editor replacement through the gallery

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Add console-local selection state for the active action editor slot**

Near the existing section state (`activeSection`, `activeActionEditorGroupId`, `expandedActionEditorActionGroups`, `openGalleryMenuId`, `galleryFeedbackMessage`), add a dedicated field for the slot currently choosing from the library:

```ts
let activeActionEditorLibrarySlot: PetVisualSlot | null = null;
```

When switching away from the assets/gallery flow, clear it only when doing so would otherwise leave stale replacement context behind.

- [ ] **Step 2: Replace the action-group upload control with a library CTA**

In `renderActionEditorStateGroupDetail(...)`, replace the current upload label block:

```ts
<label class="pet-console-button pet-console-button--primary">
  <span>导入图片</span>
  <input data-settings-input="${actionGroup.slot}" type="file" accept="image/*" />
</label>
```

with action-editor-selection UI shaped like:

```ts
<button
  class="pet-console-button pet-console-button--primary"
  type="button"
  data-action-editor-choose-library="${actionGroup.slot}"
>
  从图片库选择
</button>
```

If you add helper copy, keep it quiet and slot-local:

```ts
<p class="pet-action-editor-action-group__hint" data-action-editor-library-hint>
  当前仅支持从图片库替换素材
</p>
```

- [ ] **Step 3: Teach the gallery render path to show action-editor-selection framing and apply actions**

Expand `renderGalleryCards(...)` and `renderGalleryPanel(...)` to accept selection-mode input, for example:

```ts
function renderGalleryCards({
  items,
  origin,
  openMenuId,
  activeActionEditorLibrarySlot,
}: {
  items: readonly (PetGalleryItem | PetSystemGalleryItem)[];
  origin: PetGalleryOrigin;
  openMenuId: string | null;
  activeActionEditorLibrarySlot: PetVisualSlot | null;
}): string
```

Then render a selection-mode affordance when `activeActionEditorLibrarySlot !== null`, such as:

```ts
<button
  class="pet-console-button pet-console-button--ghost"
  type="button"
  data-gallery-apply="${itemId}"
>
  应用到当前槽位
</button>
```

Also add gallery framing that keeps the current slot visible:

```ts
<p class="pet-gallery-panel__selection" data-gallery-selection-slot>
  当前替换槽位：${activeActionEditorLibrarySlot}
</p>
```

- [ ] **Step 4: Wire assets-to-gallery navigation from the new action editor CTA**

Inside the `activeSection === "assets"` branch of `syncMarkup()`, replace the upload-input handler path with button handlers like:

```ts
const chooseLibraryAction = root.querySelector<HTMLButtonElement>(
  `[data-action-editor-choose-library="${slot}"]`,
);

chooseLibraryAction?.addEventListener('click', () => {
  activeActionEditorLibrarySlot = slot;
  activeSection = 'gallery';
  openGalleryMenuId = null;
  galleryFeedbackMessage = DEFAULT_GALLERY_FEEDBACK;
  syncMarkup();
});
```

Delete the old `input.addEventListener("change", ...)` branch entirely from the action editor action-group flow.

- [ ] **Step 5: Add a single helper that resolves gallery items back into a slot source**

Create a small helper inside `src/pet-console-app.ts` to keep the apply logic deterministic:

```ts
function resolveGallerySourceForItem({
  itemId,
  systemItems,
  galleryItems,
}: {
  itemId: string;
  systemItems: readonly PetSystemGalleryItem[];
  galleryItems: readonly PetGalleryItem[];
}): string | null {
  const systemMatch = systemItems.find((item) => item.id === itemId);
  if (systemMatch) return systemMatch.src;

  const userMatch = galleryItems.find((item) => item.id === itemId);
  return userMatch?.src ?? null;
}
```

Use this helper from the gallery apply action so missing items fail safely instead of mutating state with `undefined`.

- [ ] **Step 6: Wire gallery apply to `appearanceSources[slot]` and return to the edited action editor detail**

Inside the `activeSection === "gallery"` branch, add handlers for `[data-gallery-apply]` that:

```ts
const source = resolveGallerySourceForItem({
  itemId,
  systemItems: systemGalleryItems,
  galleryItems: preferences.galleryItems,
});

if (!activeActionEditorLibrarySlot || !source) {
  galleryFeedbackMessage = '应用失败，请稍后重试';
  syncGalleryFeedback();
  return;
}

preferences = {
  ...preferences,
  appearanceSources: {
    ...preferences.appearanceSources,
    [activeActionEditorLibrarySlot]: source,
  },
};
appearanceConfig = applySavedAppearanceSources(appearance, preferences.appearanceSources);
activeSection = 'assets';
galleryFeedbackMessage = DEFAULT_GALLERY_FEEDBACK;
persist();
syncMarkup();
```

Keep `activeActionEditorGroupId` intact so the user lands back in the same state-group detail after apply.

- [ ] **Step 7: Re-run the focused console test file**

Run: `npx vitest run src/pet-console-app.test.ts`

Expected: PASS.

### Task 3: Restyle the action editor CTA and gallery selection framing

**Files:**
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`
- Test: `src/styles.test.ts`

- [ ] **Step 1: Add styling for the new action editor helper copy / selection framing if introduced**

Update or add selectors such as:

```css
.pet-action-editor-action-group__hint {
  margin: 0;
  color: var(--pet-console-subtle);
  font-size: 12px;
  line-height: 1.33;
}

.pet-gallery-panel__selection {
  margin: 0;
  color: var(--pet-console-muted);
  font-size: 13px;
  font-weight: 500;
}
```

Do not invent a separate upload-control visual language; keep the CTA on `.pet-console-button.pet-console-button--primary`.

- [ ] **Step 2: Update style tests only if new selectors or button-layout guarantees are added**

If you add the selectors above, lock them with assertions such as:

```ts
expectRuleContains('.pet-action-editor-action-group__hint', [
  /font-size:\s*12px;/,
  /color:\s*var\(--pet-console-subtle\);/,
]);

expectRuleContains('.pet-gallery-panel__selection', [
  /font-size:\s*13px;/,
  /font-weight:\s*500;/,
]);
```

- [ ] **Step 3: Run the style test**

Run: `npx vitest run src/styles.test.ts`

Expected: PASS.

### Task 4: Full verification

**Files:**
- Modify: `src/pet-console-app.ts`
- Modify: `src/pet-console-app.test.ts`
- Modify: `src/styles.css`
- Modify: `src/styles.test.ts`

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 2: Run the build**

Run: `npm run build`

Expected: PASS (`tsc && vite build`).

- [ ] **Step 3: Check diagnostics on changed files**

Run language-server diagnostics on:

- `src/pet-console-app.ts`
- `src/pet-console-app.test.ts`
- `src/styles.css`
- `src/styles.test.ts`

Expected: no new errors introduced by the feature.

## Self-Review

- **Spec coverage:** This plan covers removal of action editor local upload, addition of slot-aware library entry, apply-back-to-slot behavior, persistence through `appearanceSources[slot]`, button-style alignment, error handling, and required tests.
- **Placeholder scan:** No `TODO`, `TBD`, or “implement later” placeholders remain. Each task names concrete files, selectors, helper names, and commands.
- **Type consistency:** The plan uses one slot-selection state name (`activeActionEditorLibrarySlot`) and one apply helper name (`resolveGallerySourceForItem`) consistently across all tasks.
