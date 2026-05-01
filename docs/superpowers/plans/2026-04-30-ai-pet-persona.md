# AI Pet Persona Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a lightweight suite-scoped AI persona that can be edited as desktop-pet traits and injected into AI chat as a system-level context message.

**Architecture:** Persona data lives on `PetSuite` / `PetPortableSuite` and is projected through `PetPreferences` for the active suite. `pet-chat-ai-responder.ts` prepends a generated `system` message before user/assistant chat history; provider settings and credentials remain app/credential-scoped.

**Tech Stack:** Vanilla TypeScript, Vitest, existing `PetPreferences` persistence/service layer, existing AI Gateway message contract.

---

## File Map

- Create: `src/pet-ai-persona.ts` — `PetAiPersona` types, default/sanitize/clone, prompt assembly.
- Modify: `src/pet-preferences.ts` — add persona to suite schema, sanitize, active projection, export/import, save synchronization.
- Modify: `src/pet-preferences-service.ts` — add `setActiveSuitePersona`, clone/create suite persona.
- Modify: `src/pet-chat-ai-responder.ts` — accept optional persona and prepend generated system message.
- Modify: `src/pet-console-app.ts` — map traits panel draft to active suite persona and persist edits.
- Tests: `src/pet-ai-persona.test.ts`, `src/pet-preferences.test.ts`, `src/pet-preferences-service.test.ts`, `src/pet-chat-ai-responder.test.ts`, `src/pet-console-app.test.ts`.

## Task 1: Persona model and prompt assembly

**Files:**
- Create: `src/pet-ai-persona.ts`
- Test: `src/pet-ai-persona.test.ts`

- [ ] **Step 1: Write failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { createDefaultPetAiPersona, createPetAiPersonaSystemPrompt, sanitizePetAiPersona } from './pet-ai-persona';

describe('pet AI persona', () => {
  it('sanitizes identity, traits, style, and memory without accepting secrets', () => {
    expect(sanitizePetAiPersona({
      identity: { name: '  小火花  ', species: '  猫  ' },
      soul: { coreTraits: [' 温柔 ', '', '黏人'], relationshipToUser: '喜欢陪用户写代码' },
      speechStyle: { tone: '  元气但不吵  ', catchphrases: ['喵', ''], exampleLines: ['今天也要加油喵'] },
      behaviorHints: { responseLength: 'short', preferredEmotions: ['happy', 'shy'] },
      memorySummary: '用户喜欢被叫小 Q',
    })).toMatchObject({
      identity: { name: '小火花', species: '猫' },
      soul: { coreTraits: ['温柔', '黏人'], relationshipToUser: '喜欢陪用户写代码' },
      speechStyle: { tone: '元气但不吵', catchphrases: ['喵'], exampleLines: ['今天也要加油喵'] },
      behaviorHints: { responseLength: 'short', preferredEmotions: ['happy', 'shy'] },
      memorySummary: '用户喜欢被叫小 Q',
    });
  });

  it('builds a system-level prompt from persona fields', () => {
    const prompt = createPetAiPersonaSystemPrompt(sanitizePetAiPersona({
      identity: { name: '小火花', species: '猫' },
      soul: { coreTraits: ['温柔', '黏人'] },
      speechStyle: { tone: '元气但不吵', catchphrases: ['喵'] },
      memorySummary: '用户喜欢被叫小 Q',
    }));

    expect(prompt).toContain('You are the current desktop pet');
    expect(prompt).toContain('Name: 小火花');
    expect(prompt).toContain('Core traits: 温柔, 黏人');
    expect(prompt).toContain('Stay in this pet persona');
  });

  it('keeps default persona minimal and safe', () => {
    expect(createDefaultPetAiPersona()).toMatchObject({
      schemaVersion: 1,
      identity: { name: '' },
      soul: { coreTraits: [] },
      speechStyle: { tone: '' },
    });
  });
});
```

- [ ] **Step 2: Verify red**

Run: `npx vitest run src/pet-ai-persona.test.ts`
Expected: FAIL because `src/pet-ai-persona.ts` does not exist.

- [ ] **Step 3: Implement minimal model**

Implement exported `PetAiPersona`, `createDefaultPetAiPersona`, `sanitizePetAiPersona`, `clonePetAiPersona`, and `createPetAiPersonaSystemPrompt`. Trim strings, drop empty array items, cap array sizes to small values, and omit obvious secrets with `/api[_-]?key|access[_-]?token|authorization/i`.

- [ ] **Step 4: Verify green**

Run: `npx vitest run src/pet-ai-persona.test.ts`
Expected: PASS.

## Task 2: Persist persona on suites

**Files:**
- Modify: `src/pet-preferences.ts`
- Modify: `src/pet-preferences-service.ts`
- Test: `src/pet-preferences.test.ts`
- Test: `src/pet-preferences-service.test.ts`

- [ ] **Step 1: Write failing tests**

Add tests asserting: default active suite has empty persona; `sanitizePetPreferences` preserves sanitized suite persona; `exportActivePetSuitePackage` includes persona; `importPetSuitePackage` preserves persona; `duplicateActiveSuite` clones persona.

- [ ] **Step 2: Verify red**

Run: `npx vitest run src/pet-preferences.test.ts src/pet-preferences-service.test.ts`
Expected: FAIL because `aiPersona` does not exist on suite/preferences.

- [ ] **Step 3: Implement persistence**

Add `aiPersona: PetAiPersona` to `PetPreferences`, `PetSuite`, and `PetPortableSuite`. Sanitize via `sanitizePetAiPersona`, clone via `clonePetAiPersona`, synchronize active suite input, and add `setActiveSuitePersona` to the preferences service.

- [ ] **Step 4: Verify green**

Run: `npx vitest run src/pet-preferences.test.ts src/pet-preferences-service.test.ts`
Expected: PASS.

## Task 3: Inject persona into AI chat

**Files:**
- Modify: `src/pet-chat-ai-responder.ts`
- Test: `src/pet-chat-ai-responder.test.ts`

- [ ] **Step 1: Write failing tests**

Add one test for `createPetChatAiResponder({ aiPersona })` prepending `{ role: 'system' }`, and one test that empty default persona does not prepend a blank system message.

- [ ] **Step 2: Verify red**

Run: `npx vitest run src/pet-chat-ai-responder.test.ts`
Expected: FAIL because responder has no `aiPersona` option.

- [ ] **Step 3: Implement injection**

Accept optional `aiPersona` in responder inputs, generate prompt with `createPetAiPersonaSystemPrompt`, and pass `[systemMessage, ...messages]` only when the prompt is non-empty.

- [ ] **Step 4: Verify green**

Run: `npx vitest run src/pet-chat-ai-responder.test.ts`
Expected: PASS.

## Task 4: Persist traits panel to persona

**Files:**
- Modify: `src/pet-console-app.ts`
- Test: `src/pet-console-app.test.ts`

- [ ] **Step 1: Write failing tests**

Add tests that editing traits name/preference/range writes active suite `aiPersona`, and switching suites reloads traits draft from that suite.

- [ ] **Step 2: Verify red**

Run: `npx vitest run src/pet-console-app.test.ts`
Expected: FAIL because traits are currently local draft only.

- [ ] **Step 3: Implement console mapping**

Map active suite persona to `PetTraitsDraft`, map draft back to persona, call `preferencesService.setActiveSuitePersona`, and update hint text that traits are saved with the suite.

- [ ] **Step 4: Verify green**

Run: `npx vitest run src/pet-console-app.test.ts`
Expected: PASS.

## Task 5: Final verification

- [ ] Run LSP diagnostics on modified `src/*.ts` files.
- [ ] Run related tests: `npx vitest run src/pet-ai-persona.test.ts src/pet-preferences.test.ts src/pet-preferences-service.test.ts src/pet-chat-ai-responder.test.ts src/pet-console-app.test.ts`.
- [ ] Run full tests: `npm test`.
- [ ] Run build: `npm run build`.
- [ ] Do not commit unless the user explicitly asks.

## Self-Review

- Spec coverage: suite-scoped persona, non-sensitive boundaries, system-level prompt injection, context budget/sanitize, and traits editing are covered.
- Placeholder scan: no `TBD`, `TODO`, or unspecified implementation steps remain.
- Type consistency: the field name is consistently `aiPersona`; prompt helper is `createPetAiPersonaSystemPrompt`.
