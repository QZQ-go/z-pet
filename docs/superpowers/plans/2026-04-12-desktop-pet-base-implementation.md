# Desktop Pet Base Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first desktop-pet base for `z-pet`: a transparent, frameless, always-on-top Tauri window that displays a single draggable PNG pet with a lightweight idle animation.

**Architecture:** Keep the native window shell in Tauri config, keep visual rendering in the frontend, and isolate a minimal `idle` pet state into a small TypeScript module. Use a temporary PNG asset now so the window/presentation foundation is complete before real character art arrives.

**Tech Stack:** Tauri 2, Vite, TypeScript, CSS, Vitest, jsdom

---

## File map

- Modify: `package.json` — add a test script and dev dependencies for Vitest/jsdom
- Modify: `index.html` — replace the scaffolded app page with the pet stage root
- Modify: `src/main.ts` — bootstrap the pet stage instead of the greet demo
- Modify: `src/styles.css` — transparent page, stage layout, drag region styling, idle animation
- Modify: `src-tauri/tauri.conf.json` — desktop-pet window config
- Create: `src/pet-state.ts` — minimal pet mode model and selectors
- Create: `src/pet-state.test.ts` — tests for the minimal state module
- Create: `src/pet-stage.ts` — render the stage DOM from the pet state + asset URL
- Create: `src/pet-stage.test.ts` — tests for stage markup and drag-region behavior
- Create: `src/assets/pet-idle.png` — temporary placeholder asset copied from an existing local PNG

> Do **not** create git commits while executing this plan unless the user explicitly asks for them.

### Task 1: Add a minimal frontend test harness and pet state module

**Files:**
- Modify: `package.json`
- Create: `src/pet-state.ts`
- Create: `src/pet-state.test.ts`

- [ ] **Step 1: Add frontend test dependencies and script**

Update `package.json` so it includes a test script and Vitest tooling:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "tauri": "tauri",
    "test": "vitest run"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2",
    "typescript": "~5.6.2",
    "vite": "^6.0.3",
    "vitest": "^2",
    "jsdom": "^25"
  }
}
```

- [ ] **Step 2: Install the new dependencies**

Run:

```bash
npm install
```

Expected: install succeeds and `package-lock.json` updates.

- [ ] **Step 3: Write the failing state test first**

Create `src/pet-state.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createPetState, getPetModeClass } from './pet-state';

describe('pet-state', () => {
  it('creates the default idle pet state', () => {
    expect(createPetState()).toEqual({ mode: 'idle' });
  });

  it('maps idle mode to a stable CSS class', () => {
    expect(getPetModeClass({ mode: 'idle' })).toBe('pet--idle');
  });
});
```

- [ ] **Step 4: Run the test and verify it fails for the expected reason**

Run:

```bash
npm run test -- src/pet-state.test.ts
```

Expected: FAIL because `./pet-state` does not exist yet.

- [ ] **Step 5: Implement the minimal state module**

Create `src/pet-state.ts`:

```ts
export type PetMode = 'idle';

export interface PetState {
  mode: PetMode;
}

export function createPetState(): PetState {
  return { mode: 'idle' };
}

export function getPetModeClass(state: PetState): string {
  return `pet--${state.mode}`;
}
```

- [ ] **Step 6: Re-run the test and verify it passes**

Run:

```bash
npm run test -- src/pet-state.test.ts
```

Expected: PASS.

### Task 2: Replace the scaffolded app with a tested pet stage renderer

**Files:**
- Modify: `src/main.ts`
- Modify: `index.html`
- Create: `src/pet-stage.ts`
- Create: `src/pet-stage.test.ts`

- [ ] **Step 1: Write the failing pet stage test first**

Create `src/pet-stage.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createPetState } from './pet-state';
import { renderPetStage } from './pet-stage';

describe('pet-stage', () => {
  it('renders a draggable stage with the pet image and idle class', () => {
    const markup = renderPetStage({
      state: createPetState(),
      assetUrl: '/src/assets/pet-idle.png',
    });

    expect(markup).toContain('data-tauri-drag-region');
    expect(markup).toContain('class="pet-stage pet--idle"');
    expect(markup).toContain('alt="Desktop pet"');
  });
});
```

- [ ] **Step 2: Run the test and verify it fails for the expected reason**

Run:

```bash
npm run test -- src/pet-stage.test.ts
```

Expected: FAIL because `./pet-stage` does not exist yet.

- [ ] **Step 3: Implement the stage renderer**

Create `src/pet-stage.ts`:

```ts
import { getPetModeClass, type PetState } from './pet-state';

interface RenderPetStageOptions {
  state: PetState;
  assetUrl: string;
}

export function renderPetStage({ state, assetUrl }: RenderPetStageOptions): string {
  return `
    <div class="pet-shell">
      <div class="pet-stage ${getPetModeClass(state)}" data-tauri-drag-region>
        <img class="pet-image" src="${assetUrl}" alt="Desktop pet" draggable="false" />
      </div>
    </div>
  `.trim();
}
```

- [ ] **Step 4: Re-run the test and verify it passes**

Run:

```bash
npm run test -- src/pet-stage.test.ts
```

Expected: PASS.

- [ ] **Step 5: Replace the default HTML shell with a minimal mount point**

Update `index.html` body to:

```html
<body>
  <main id="app"></main>
</body>
```

Update the title to:

```html
<title>z-pet</title>
```

- [ ] **Step 6: Replace the scaffolded main entry**

Update `src/main.ts` to:

```ts
import './styles.css';
import petIdleUrl from './assets/pet-idle.png';
import { renderPetStage } from './pet-stage';
import { createPetState } from './pet-state';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('App root #app was not found');
}

app.innerHTML = renderPetStage({
  state: createPetState(),
  assetUrl: petIdleUrl,
});
```

### Task 3: Apply desktop-pet window config and visual styling

**Files:**
- Modify: `src-tauri/tauri.conf.json`
- Modify: `src/styles.css`
- Create: `src/assets/pet-idle.png`

- [ ] **Step 1: Prepare the temporary pet asset**

Copy the existing local icon asset into the frontend asset path as a temporary placeholder:

```bash
cp src-tauri/icons/icon.png src/assets/pet-idle.png
```

Expected: `src/assets/pet-idle.png` exists and is importable by Vite.

- [ ] **Step 2: Update the Tauri window config**

Update the single window entry in `src-tauri/tauri.conf.json` to the desktop-pet shape:

```json
{
  "title": "z-pet",
  "width": 360,
  "height": 480,
  "decorations": false,
  "transparent": true,
  "alwaysOnTop": true,
  "resizable": false,
  "shadow": false
}
```

Keep the rest of the existing build/bundle config unchanged.

- [ ] **Step 3: Replace the scaffolded styles with the pet stage styles**

Update `src/styles.css` to:

```css
:root {
  color-scheme: light;
  font-family: Inter, Avenir, Helvetica, Arial, sans-serif;
  color: #111;
  background: transparent;
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

html,
body,
#app {
  width: 100%;
  height: 100%;
  margin: 0;
  background: transparent;
  overflow: hidden;
}

body {
  user-select: none;
}

.pet-shell {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: transparent;
}

.pet-stage {
  width: min(88vw, 320px);
  height: min(92vh, 440px);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: transparent;
}

.pet-image {
  width: auto;
  max-width: 100%;
  max-height: 100%;
  pointer-events: none;
  transform-origin: center bottom;
}

.pet--idle .pet-image {
  animation: pet-breathe 4.8s ease-in-out infinite, pet-sway 5.6s ease-in-out infinite;
}

@keyframes pet-breathe {
  0%,
  100% {
    transform: scaleX(1) scaleY(1);
  }

  50% {
    transform: scaleX(1.02) scaleY(0.985);
  }
}

@keyframes pet-sway {
  0%,
  100% {
    rotate: -1deg;
  }

  50% {
    rotate: 1deg;
  }
}
```

- [ ] **Step 4: Build the frontend and verify it still compiles**

Run:

```bash
npm run build
```

Expected: PASS.

### Task 4: Full verification and runtime smoke check

**Files:**
- Verify only: working tree outputs and app behavior

- [ ] **Step 1: Run the full test suite**

Run:

```bash
npm run test
```

Expected: PASS with both `src/pet-state.test.ts` and `src/pet-stage.test.ts` green.

- [ ] **Step 2: Build the Tauri bundle**

Run:

```bash
npm run tauri build
```

Expected: PASS and a desktop bundle is produced.

- [ ] **Step 3: Run the app for manual QA**

Run:

```bash
npm run tauri dev
```

Verify manually:

- the window is transparent and frameless
- the window stays on top of other windows
- the pet image is visible without a rectangular background
- dragging the pet moves the window
- the idle animation loops smoothly

- [ ] **Step 4: Record any platform caveats without expanding scope**

If macOS or Windows behavior differs, note it in the execution summary, but do not add click-through, tray, or extra state work in this implementation pass.
