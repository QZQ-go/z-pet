import { describe, expect, it } from 'vitest';
import { createPortablePetAiPersona, createDefaultPetAiPersona } from '../ai/pet-ai-persona';
import { createPetSuitePackageManifestFixture } from '../suite/pet-suite-package-manifest-fixture';
import { parsePetSuitePackageManifestJson, serializePetSuitePackageManifest } from '../suite/pet-suite-package-manifest';

describe('research sidecar and runtime package separation', () => {
  it('keeps supported persona/lore fields without retaining an injected research packet', () => {
    const manifest = createPetSuitePackageManifestFixture({
      knowledgeSkill: { schemaVersion: 1, kind: 'lore', text: 'Synthetic public background.', source: 'Synthetic fixture', spoilerPolicy: 'safe' },
    });
    const persona = createDefaultPetAiPersona();
    persona.memorySummary = 'Private synthetic preference.';
    manifest.suite.aiPersona = createPortablePetAiPersona(persona);
    const researchPacket = { format: 'zpet-character-context', version: 1, review: { userConfirmed: true } };
    const parsed = parsePetSuitePackageManifestJson(JSON.stringify({
      ...manifest,
      characterContext: researchPacket,
      suite: { ...manifest.suite, characterContext: researchPacket },
    }));

    expect(parsed).not.toBeNull();
    expect(parsed!.suite.knowledgeSkill).toEqual(manifest.suite.knowledgeSkill);
    expect(parsed!.suite.aiPersona).toEqual(manifest.suite.aiPersona);
    expect(parsed!.suite.aiPersona?.memorySummary).toBeUndefined();
    const serialized = serializePetSuitePackageManifest(parsed!);
    expect(serialized).not.toContain('zpet-character-context');
    expect(serialized).not.toContain('characterContext');
    expect(serialized).not.toContain('userConfirmed');
  });

  it('does not treat a standalone sidecar as a zpet manifest', () => {
    expect(parsePetSuitePackageManifestJson(JSON.stringify({ format: 'zpet-character-context', version: 1 }))).toBeNull();
  });
});
