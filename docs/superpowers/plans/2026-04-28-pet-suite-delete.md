# Pet Suite Delete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a safe delete flow for desktop pet suites in the control console, with a more-menu entry, confirmation dialog, active-suite fallback, and tests.

**Architecture:** Reuse the existing `deleteSuite()` preferences-service mutation as the canonical state change, then wire a suite-card more-menu and confirmation dialog in `src/pet-console-app.ts`. Keep the delete flow suite-library-only: deleting a suite must not delete asset-store files or teach runtime about suite-management actions.

**Tech Stack:** TypeScript, Vanilla DOM UI in `src/pet-console-app.ts`, Vitest + jsdom, existing localStorage-backed preferences service.

---

## File map

- Modify: `src/pet-preferences-service.ts`
  - Add a small helper that decides whether a suite is deletable in the current model.
  - Make `deleteSuite()` reject deletion for the default/system suite as well as the last remaining suite.
- Modify: `src/pet-preferences-service.test.ts`
  - Add service tests for the new non-deletable default suite rule.
- Modify: `src/pet-console-app.ts`
  - Add suite-card menu trigger/rendering.
  - Add local UI state for the open suite menu and pending delete confirmation.
  - Add a lightweight confirmation dialog rendered only in the suite panel.
  - Wire delete success/failure to the existing toast controller and preferences service.
- Modify: `src/pet-console-app.test.ts`
  - Add UI tests for delete menu visibility, confirmation, cancel, active-suite fallback, and failure handling.

### Task 1: Harden suite deletion rules in the preferences service

**Files:**
- Modify: `src/pet-preferences-service.ts`
- Test: `src/pet-preferences-service.test.ts`

- [ ] **Step 1: Write the failing service test for non-deletable default suite**

Add this test next to the existing suite CRUD tests in `src/pet-preferences-service.test.ts`:

```ts
  it('keeps the default suite when delete is requested even if another suite exists', () => {
    const service = createPetPreferencesService({ storage: createStorageStub() });
    service.createSuite('Second pet');

    const afterDelete = service.deleteSuite('default-suite');

    expect(afterDelete.suiteLibrary.activeSuiteId).toBe('suite-1');
    expect(afterDelete.suiteLibrary.suites.map((suite) => suite.id)).toEqual([
      'default-suite',
      'suite-1',
    ]);
  });
```

- [ ] **Step 2: Run the service test to verify it fails**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts
```

Expected: FAIL on the new test because `deleteSuite('default-suite')` currently removes the default suite whenever another suite exists.

- [ ] **Step 3: Write the minimal service guard**

Update `src/pet-preferences-service.ts` to import the default suite id and guard deletion through a helper:

```ts
import {
  DEFAULT_PET_SUITE_ID,
  DEFAULT_PET_SUITE_NAME,
  type PetGalleryItem,
  type PetPreferences,
  type PetSuite,
  loadPetPreferences,
  savePetPreferences,
  sanitizePetPreferences,
} from './pet-preferences';
```

Add this helper near `getActiveSuite()` / `createBlankSuite()` helpers in the same file:

```ts
function canDeleteSuite(snapshot: PetPreferences, suiteId: string): boolean {
  if (suiteId === DEFAULT_PET_SUITE_ID) {
    return false;
  }

  return snapshot.suiteLibrary.suites.length > 1;
}
```

Then update `deleteSuite()` to use it:

```ts
    deleteSuite(suiteId) {
      return commit((currentSnapshot) => {
        if (!canDeleteSuite(currentSnapshot, suiteId)) {
          return currentSnapshot;
        }

        const suites = currentSnapshot.suiteLibrary.suites.filter((suite) => suite.id !== suiteId);

        if (suites.length === currentSnapshot.suiteLibrary.suites.length || suites.length === 0) {
          return currentSnapshot;
        }

        const activeSuiteId = currentSnapshot.suiteLibrary.activeSuiteId === suiteId
          ? suites[0].id
          : currentSnapshot.suiteLibrary.activeSuiteId;

        return {
          ...currentSnapshot,
          suiteLibrary: {
            activeSuiteId,
            suites,
          },
        };
      });
    },
```

- [ ] **Step 4: Run the service test to verify it passes**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts
```

Expected: PASS. Existing delete tests still pass, and the new default-suite guard test now passes.

- [ ] **Step 5: Commit**

```bash
git add src/pet-preferences-service.ts src/pet-preferences-service.test.ts
git commit -m "feat: protect non-deletable pet suites"
```

### Task 2: Add suite-card menu + confirmation delete flow in the console UI

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write the failing UI tests for delete affordance and confirmation**

Add these tests in `src/pet-console-app.test.ts` near the existing suite panel tests:

```ts
  it('shows delete in the suite menu only for deletable suites', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 'suite-user',
        suites: [
          {
            id: 'default-suite',
            name: 'Default Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
          {
            id: 'suite-user',
            name: 'Moon Rabbit',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
        ],
      },
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });
    openSuitePanel(root);

    const defaultMenuTrigger = root.querySelector('[data-suite-menu-trigger="default-suite"]');
    const userMenuTrigger = root.querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-user"]');

    expect(defaultMenuTrigger).toBeNull();
    expect(userMenuTrigger).not.toBeNull();

    userMenuTrigger?.click();

    expect(root.querySelector('[data-suite-action="delete"][data-suite-action-id="suite-user"]')).not.toBeNull();
  });

  it('confirms suite deletion, removes the suite, and falls back to the remaining active suite', async () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 'suite-user',
        suites: [
          {
            id: 'default-suite',
            name: 'Default Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
          {
            id: 'suite-user',
            name: 'Moon Rabbit',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
        ],
      },
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });
    openSuitePanel(root);

    root
      .querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-user"]')
      ?.click();
    root
      .querySelector<HTMLButtonElement>('[data-suite-action="delete"][data-suite-action-id="suite-user"]')
      ?.click();

    expect(root.textContent).toContain('删除套组？');
    expect(root.textContent).toContain('Moon Rabbit');

    root
      .querySelector<HTMLButtonElement>('[data-suite-delete-confirm="suite-user"]')
      ?.click();
    await Promise.resolve();

    const persisted = loadPetPreferences(storage);
    expect(persisted.suiteLibrary.activeSuiteId).toBe('default-suite');
    expect(persisted.suiteLibrary.suites.map((suite) => suite.id)).toEqual(['default-suite']);
    expect(root.querySelector('[data-suite-card="suite-user"]')).toBeNull();
    expect(root.querySelector('[data-suite-card="default-suite"]')?.getAttribute('data-suite-active')).toBe('true');
    expect(toastControllerShowMock).toHaveBeenCalledWith({
      title: '套组已删除',
      message: '已切换到 Default Pet。',
      tone: 'success',
    });
  });

  it('cancels suite deletion without mutating preferences', () => {
    const root = document.createElement('div');
    const storage = createStorageStub();

    savePetPreferences(storage, {
      petScale: 1,
      restConfig: DEFAULT_PET_REST_CONFIG,
      appearanceSources: {},
      actionEditorActionGroupSettings: {},
      dividerPercent: 50,
      suiteLibrary: {
        activeSuiteId: 'suite-user',
        suites: [
          {
            id: 'default-suite',
            name: 'Default Pet',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
          {
            id: 'suite-user',
            name: 'Moon Rabbit',
            restConfig: DEFAULT_PET_REST_CONFIG,
            appearanceSources: {},
            appearanceRefs: {},
            actionEditorActionGroupSettings: {},
            createdActionGroups: [],
          },
        ],
      },
    });

    mountPetConsoleApp(root, {
      appearance: createTestAppearance(),
      storage,
    });
    openSuitePanel(root);

    root
      .querySelector<HTMLButtonElement>('[data-suite-menu-trigger="suite-user"]')
      ?.click();
    root
      .querySelector<HTMLButtonElement>('[data-suite-action="delete"][data-suite-action-id="suite-user"]')
      ?.click();
    root
      .querySelector<HTMLButtonElement>('[data-suite-delete-cancel]')
      ?.click();

    expect(loadPetPreferences(storage).suiteLibrary.suites.map((suite) => suite.id)).toEqual([
      'default-suite',
      'suite-user',
    ]);
    expect(root.querySelector('[data-suite-card="suite-user"]')).not.toBeNull();
  });
```

- [ ] **Step 2: Run the console test file to verify it fails**

Run:

```bash
npx vitest run src/pet-console-app.test.ts
```

Expected: FAIL because the suite panel currently has no `data-suite-menu-trigger`, no delete action, and no confirmation UI.

- [ ] **Step 3: Add suite-menu rendering and confirmation markup**

In `src/pet-console-app.ts`, add a small helper near `isDefaultPetSuite()`:

```ts
function canDeleteSuiteCard(suiteLibrary: PetSuiteLibrary, suite: PetSuite): boolean {
  return suite.id !== DEFAULT_PET_SUITE_ID && suiteLibrary.suites.length > 1;
}
```

Then update `renderSuitePanel()` so each deletable suite card gets a menu trigger and menu, plus an optional confirmation dialog. Change the function signature and markup like this:

```ts
function renderSuitePanel({
  suiteLibrary,
  openSuiteMenuId,
  pendingDeleteSuiteId,
}: {
  suiteLibrary: PetSuiteLibrary;
  openSuiteMenuId: string | null;
  pendingDeleteSuiteId: string | null;
}): string {
  const activeSuite = resolveActivePetSuite(suiteLibrary);
  const pendingDeleteSuite = pendingDeleteSuiteId
    ? suiteLibrary.suites.find((suite) => suite.id === pendingDeleteSuiteId) ?? null
    : null;

  return `
    <section class="pet-console-panel" data-console-panel="suite">
      ...
      <div class="pet-console-suite-grid" aria-label="桌宠套组列表">
        ${suiteLibrary.suites.map((suite) => {
          const isActiveSuite = suite.id === activeSuite.id;
          const canDeleteSuite = canDeleteSuiteCard(suiteLibrary, suite);
          const isMenuOpen = openSuiteMenuId === suite.id;
          ...
          return `
            <article class="pet-console-suite-card" data-suite-card="${suiteId}" data-suite-active="${isActiveSuite ? 'true' : 'false'}">
              <div class="pet-console-suite-card__copy">
                ...
              </div>
              <div class="pet-console-suite-card__actions">
                <button
                  class="pet-console-button ${isActiveSuite ? 'pet-console-button--ghost' : 'pet-console-button--primary'}"
                  type="button"
                  data-suite-switch="${suiteId}"
                  ${isActiveSuite ? 'disabled' : ''}
                >
                  ${switchCopy}
                </button>
                ${canDeleteSuite ? `
                  <div class="pet-console-suite-card__menu-shell">
                    <button
                      class="pet-console-button pet-gallery-card__menu-trigger"
                      type="button"
                      data-suite-menu-trigger="${suiteId}"
                      aria-haspopup="menu"
                      aria-controls="suite-menu-${suiteId}"
                      aria-expanded="${isMenuOpen ? 'true' : 'false'}"
                      aria-label="更多操作"
                    >
                      ⋯
                    </button>
                    <div
                      class="pet-gallery-card__menu"
                      id="suite-menu-${suiteId}"
                      data-suite-menu="${suiteId}"
                      role="menu"
                      ${isMenuOpen ? '' : 'hidden'}
                    >
                      <button
                        class="pet-context-menu__action"
                        type="button"
                        data-suite-action="delete"
                        data-suite-action-id="${suiteId}"
                        role="menuitem"
                      >
                        删除套组
                      </button>
                    </div>
                  </div>
                `.trim() : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
      ${pendingDeleteSuite ? `
        <div class="pet-console-confirm" data-suite-delete-dialog="${escapeHtml(pendingDeleteSuite.id)}" role="dialog" aria-modal="true" aria-labelledby="suite-delete-title">
          <div class="pet-console-confirm__card">
            <h3 id="suite-delete-title">删除套组？</h3>
            <p>“${escapeHtml(pendingDeleteSuite.name)}” 删除后将无法恢复。</p>
            ${pendingDeleteSuite.id === activeSuite.id ? '<p>删除后会自动切换到另一个可用套组。</p>' : ''}
            <div class="pet-console-confirm__actions">
              <button class="pet-console-button pet-console-button--ghost" type="button" data-suite-delete-cancel>取消</button>
              <button class="pet-console-button pet-console-button--primary" type="button" data-suite-delete-confirm="${escapeHtml(pendingDeleteSuite.id)}">删除</button>
            </div>
          </div>
        </div>
      `.trim() : ''}
    </section>
  `.trim();
}
```

Update the render call inside `syncMarkup()` to pass the new UI state:

```ts
renderSuitePanel({
  suiteLibrary: preferences.suiteLibrary,
  openSuiteMenuId,
  pendingDeleteSuiteId,
})
```

- [ ] **Step 4: Add suite-section state and delete event wiring**

Still in `src/pet-console-app.ts`, add two new local state variables near the existing `openGalleryMenuId` / import/export booleans:

```ts
let openSuiteMenuId: string | null = null;
let pendingDeleteSuiteId: string | null = null;
```

Then extend the `activeSection === "suite"` branch with menu + dialog handlers:

```ts
      const suiteMenuTriggers = Array.from(
        root.querySelectorAll<HTMLButtonElement>('[data-suite-menu-trigger]'),
      );
      const suiteMenus = Array.from(
        root.querySelectorAll<HTMLElement>('[data-suite-menu]'),
      );
      const suiteMenuActions = Array.from(
        root.querySelectorAll<HTMLButtonElement>('[data-suite-action]'),
      );
      const deleteCancelAction = root.querySelector<HTMLButtonElement>('[data-suite-delete-cancel]');
      const deleteConfirmAction = root.querySelector<HTMLButtonElement>('[data-suite-delete-confirm]');

      const syncSuiteMenuState = (): void => {
        suiteMenuTriggers.forEach((trigger) => {
          const targetId = trigger.dataset.suiteMenuTrigger;
          trigger.setAttribute(
            'aria-expanded',
            targetId && openSuiteMenuId === targetId ? 'true' : 'false',
          );
        });

        suiteMenus.forEach((menu) => {
          menu.hidden = menu.dataset.suiteMenu !== openSuiteMenuId;
        });
      };

      suiteMenuTriggers.forEach((trigger) => {
        trigger.addEventListener('click', () => {
          const targetId = trigger.dataset.suiteMenuTrigger;
          if (!targetId) {
            return;
          }

          openSuiteMenuId = openSuiteMenuId === targetId ? null : targetId;
          syncSuiteMenuState();
        });
      });

      suiteMenuActions.forEach((action) => {
        action.addEventListener('click', () => {
          const suiteId = action.dataset.suiteActionId;
          if (action.dataset.suiteAction !== 'delete' || !suiteId) {
            return;
          }

          openSuiteMenuId = null;
          pendingDeleteSuiteId = suiteId;
          syncMarkup();
        });
      });

      deleteCancelAction?.addEventListener('click', () => {
        pendingDeleteSuiteId = null;
        syncMarkup();
      });

      deleteConfirmAction?.addEventListener('click', () => {
        const suiteId = deleteConfirmAction.dataset.suiteDeleteConfirm;
        if (!suiteId) {
          return;
        }

        const wasActiveSuite = suiteId === preferences.suiteLibrary.activeSuiteId;
        const nextPreferences = applyLocalPreferenceUpdate(() =>
          preferencesService.deleteSuite(suiteId),
        );
        const nextSuite = resolveActivePetSuite(nextPreferences.suiteLibrary);

        pendingDeleteSuiteId = null;
        openSuiteMenuId = null;
        resetActionEditorPickerState();
        syncMarkup();
        toastController.show({
          title: '套组已删除',
          message: wasActiveSuite ? `已切换到 ${nextSuite.name}。` : '当前桌宠未切换。',
          tone: 'success',
        });
      });
```

Finally, whenever suite import or suite switch succeeds, also clear the new suite-menu/delete-dialog state:

```ts
openSuiteMenuId = null;
pendingDeleteSuiteId = null;
```

Place those resets alongside the existing `openGalleryMenuId = null;` calls in the suite import and suite switch handlers.

- [ ] **Step 5: Run the console test file to verify it passes**

Run:

```bash
npx vitest run src/pet-console-app.test.ts
```

Expected: PASS. The suite panel now exposes delete only for deletable suites, confirms deletion, preserves state on cancel, and falls back to the remaining suite when deleting the active suite.

- [ ] **Step 6: Commit**

```bash
git add src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "feat: add pet suite delete flow"
```

### Task 3: Full verification and polish

**Files:**
- Modify: `src/pet-preferences-service.ts` (only if verification reveals gaps)
- Modify: `src/pet-console-app.ts` (only if verification reveals gaps)
- Test: `src/pet-preferences-service.test.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Run focused suite-delete tests together**

Run:

```bash
npx vitest run src/pet-preferences-service.test.ts src/pet-console-app.test.ts
```

Expected: PASS. Service- and UI-level delete behavior agree on the same invariants.

- [ ] **Step 2: Run the full test suite**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 3: Run the production build**

Run:

```bash
npm run build
```

Expected: PASS with `tsc && vite build` succeeding.

- [ ] **Step 4: Commit**

```bash
git add src/pet-preferences-service.ts src/pet-preferences-service.test.ts src/pet-console-app.ts src/pet-console-app.test.ts
git commit -m "test: verify pet suite deletion flow"
```

## Self-review

- **Spec coverage:**
  - Delete entry in suite-card more menu: covered by Task 2 render + UI tests.
  - Confirmation dialog with suite name and active-suite fallback copy: covered by Task 2 render + confirm test.
  - Active-suite fallback and last-suite protection: covered by Task 1 service guard/tests and Task 2 confirm test.
  - Non-deletable suite handling: covered by Task 1 helper/test and Task 2 menu-visibility test.
  - No asset-file deletion: preserved by limiting implementation to `preferencesService.deleteSuite()` and not touching asset-store modules.

- **Placeholder scan:**
  - No placeholder markers or deferred-implementation notes remain.

- **Type consistency:**
  - The same ids and data attributes are used consistently across code and tests: `data-suite-menu-trigger`, `data-suite-menu`, `data-suite-action`, `data-suite-action-id`, `data-suite-delete-cancel`, `data-suite-delete-confirm`.
