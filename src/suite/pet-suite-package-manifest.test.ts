import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8 } from 'fflate';
import type { PetKnowledgeSkill } from '../ai/pet-knowledge-skill';
import {
	diagnosePetSuitePackageManifest,
	parsePetSuitePackageManifestJson,
	sanitizePetSuitePackageManifest,
	serializePetSuitePackageManifest,
	type PetSuitePackageAssetRef,
	type PetSuitePackageManifest,
} from './pet-suite-package-manifest';
import {
	createFixtureActionGroup,
	createFixtureActionRoute,
	createPetSuitePackageManifestFixture,
	createSanitizedFixtureActionRoutes,
	createSingleMaterial,
} from './pet-suite-package-manifest-fixture';
import { createSystemBackedPetSuiteManifest } from './pet-suite-package-factory';
import { createPetSuiteClipPackageFixture } from './pet-suite-clip-package-fixture';
import revealFixture from './pet-action-reveal-points.fixture.json';
import { validatePetSuiteClipPackage } from './pet-suite-clip-package';
import { DEFAULT_PET_SUITE_NAME } from './pet-suite-model';

const METADATA = {
  id: 'example-pet',
  name: 'Example Pet',
  author: '',
  version: '',
  description: '',
};

describe('pet-suite-package-manifest', () => {
	it('omits stock author text from the generic authoring seed regardless of its name', () => {
		const manifest = createSystemBackedPetSuiteManifest({ ...METADATA, name: DEFAULT_PET_SUITE_NAME });
		expect(manifest.suite.actionGroups.groups.every((group) => !group.lines && !group.descriptions)).toBe(true);
	});

	it('keeps canonical group, route, and trigger identity in the shared factory', () => {
		const manifest = createSystemBackedPetSuiteManifest({ id: 'canonical', name: 'Canonical', author: '', version: '2.0.0', description: '' });
		const groups = manifest.suite.actionGroups;
		const routes = manifest.suite.actionRoutes;
		expect(groups.groups.map((group) => group.id)).toEqual([
			'idle', 'rest-phone', 'rest-tiptoe', 'rest-popsicle', 'xiaoz-sleep', 'xiaoz-stretch', 'xiaoz-butterfly',
			'feedback-head-pat', 'feedback-shy', 'feedback-phone-call', 'feedback-thinking', 'xiaoz-hover',
			'expression', 'expression-singing', 'expression-crying', 'expression-angry',
			'expression-happy', 'expression-sleepy', 'expression-smug', 'expression-confused', 'working',
		]);
		expect(routes.routes.map((route) => route.id)).toContain('route:scheduler.free-activity');
		expect(routes.routes.find((route) => route.trigger.token === 'pet-hover')?.selection).toEqual({ type: 'single', actionGroupId: 'xiaoz-hover' });
		expect(groups.groups.find((group) => group.id === 'rest-phone')?.behavior.trigger.triggerRef)
			.toBe('scheduler.free-activity');
		expect(routes.routes.find((route) => route.trigger.token === 'ai.presence.working')?.selection).toEqual({ type: 'single', actionGroupId: 'working' });
	});

	it('diagnoses unknown interaction provenance tokens instead of dropping them', () => {
		const fixture = createPetSuitePackageManifestFixture();
		const raw = JSON.stringify({ ...fixture, suite: { ...fixture.suite, interactionProfile: { origin: 'hatch-profile', upperBodyClick: 'unknown-token' } } });
		expect(diagnosePetSuitePackageManifest(raw)).toMatchObject({ code: 'invalid-interaction-profile' });
		expect(parsePetSuitePackageManifestJson(raw)).toBeNull();
	});

	it('round-trips a suite speech pose config through parse and serialize', () => {
		const fixture = createPetSuitePackageManifestFixture({
			speechPose: { version: 1, actionGroupIds: ['idle'], frequency: 'paragraph' },
		});

		const parsed = parsePetSuitePackageManifestJson(serializePetSuitePackageManifest(fixture));

		expect(parsed?.suite.speechPose).toEqual({ version: 1, actionGroupIds: ['idle'], frequency: 'paragraph' });
		// A raw config is normalized the same way: default frequency, deduped ids.
		expect(parsePetSuitePackageManifestJson(JSON.stringify({
			...fixture,
			suite: { ...fixture.suite, speechPose: { version: 1, actionGroupIds: ['idle', 'idle'] } },
		}))?.suite.speechPose).toEqual({ version: 1, actionGroupIds: ['idle'], frequency: 'reply' });
	});

	it('keeps an explicitly unbound speech pose distinct from a suite that never configured one', () => {
		const unbound = parsePetSuitePackageManifestJson(serializePetSuitePackageManifest(
			createPetSuitePackageManifestFixture({ speechPose: { version: 1, actionGroupIds: [], frequency: 'reply' } }),
		));
		expect(unbound?.suite.speechPose).toEqual({ version: 1, actionGroupIds: [], frequency: 'reply' });

		const neverConfigured = parsePetSuitePackageManifestJson(
			serializePetSuitePackageManifest(createPetSuitePackageManifestFixture({ suiteName: 'Legacy Pet' })),
		);
		expect(neverConfigured?.suite).not.toHaveProperty('speechPose');
	});

	it('refuses a declared but invalid speech pose config instead of dropping it', () => {
		const fixture = createPetSuitePackageManifestFixture();
		const invalidPoses = [
			'speech',
			{ version: 2, actionGroupIds: ['idle'] },
			{ version: 1, actionGroupIds: 'idle' },
			{ version: 1, actionGroupIds: ['idle'], frequency: 'sentence' },
		];

		for (const speechPose of invalidPoses) {
			const raw = JSON.stringify({ ...fixture, suite: { ...fixture.suite, speechPose } });
			expect(diagnosePetSuitePackageManifest(raw)).toEqual({ code: 'invalid-speech-pose' });
			expect(parsePetSuitePackageManifestJson(raw)).toBeNull();
		}
	});

	it('refuses speech pose candidates that point at undeclared action groups', () => {
		const fixture = createPetSuitePackageManifestFixture();
		const raw = JSON.stringify({
			...fixture,
			suite: { ...fixture.suite, speechPose: { version: 1, actionGroupIds: ['idle', 'missing-group'] } },
		});

		expect(diagnosePetSuitePackageManifest(raw)).toEqual({ code: 'speech-pose-unknown-action-group', actionGroupId: 'missing-group' });
		expect(parsePetSuitePackageManifestJson(raw)).toBeNull();
	});

	it('drops unknown suite fields instead of rejecting the manifest', () => {
		// Compatibility trade-off (ADR 0009): an older client that does not know
		// `speechPose` treats it exactly like this unknown field. The import
		// succeeds without speaking poses, and re-saving from that older client
		// loses the field. A new client reading a package without the field treats
		// the suite as never configured.
		const fixture = createPetSuitePackageManifestFixture();
		const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
			...fixture,
			suite: { ...fixture.suite, someFutureField: { nested: true } },
		}));

		expect(manifest).not.toBeNull();
		expect(manifest?.suite).not.toHaveProperty('someFutureField');
		expect(manifest?.suite).not.toHaveProperty('speechPose');
	});

  it('parses and serializes a canonical v3 manifest with action groups and routes', () => {
    const manifest = createPetSuitePackageManifestFixture({
      metadata: {
        id: 'imported-pet',
        name: 'Imported Pet',
        author: 'Z-Pet',
        version: '1.0.0',
        description: 'Safe package',
      },
      suiteName: '  Imported Pet  ',
      appearanceRefs: {
        idle: { type: 'package', assetId: 'idle' },
        working: { type: 'system', assetId: 'default-pet/working' },
      },
      actionGroups: {
        version: 2,
        groups: [
          createFixtureActionGroup({
            id: 'idle',
            stateGroupId: 'idle',
            slotRef: 'idle',
            materials: [createSingleMaterial({ type: 'package', assetId: 'idle' })],
            source: 'system',
            returnTarget: 'idle',
            durationMs: 5_000,
          }),
        ],
      },
      actionRoutes: createSanitizedFixtureActionRoutes([
        createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'previous'),
      ]),
      galleryItems: [
        {
          id: 'gallery-idle',
          name: 'Idle candidate',
          originalImageName: 'idle.webp',
          userImageName: '候选待机',
          assetRef: { type: 'package', assetId: 'idle' },
        },
      ],
    });

    const parsed = parsePetSuitePackageManifestJson(
      serializePetSuitePackageManifest(manifest),
    );

    expect(parsed).toEqual({
      ...manifest,
      suite: {
        ...manifest.suite,
        name: 'Imported Pet',
      },
    });
  });

  it('rejects v2 manifests and v3 manifests without canonical routes', () => {
    const v3 = createPetSuitePackageManifestFixture();

    expect(parsePetSuitePackageManifestJson(JSON.stringify({
      ...v3,
      version: 2,
    }))).toBeNull();

    const { actionRoutes: _routes, ...suiteWithoutRoutes } = v3.suite as unknown as Record<string, unknown>;
    expect(parsePetSuitePackageManifestJson(JSON.stringify({
      ...v3,
      suite: suiteWithoutRoutes,
    }))).toBeNull();

    expect(parsePetSuitePackageManifestJson(JSON.stringify({
      ...v3,
      suite: {
        ...v3.suite,
        actionRoutes: createSanitizedFixtureActionRoutes([
          createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'missing-group' }, 'previous'),
        ]),
      },
    }))).toBeNull();
  });

  it('drops route entries that sanitize would silently remove', () => {
    const v2 = createPetSuitePackageManifestFixture();

    // duplicate tokens and invalid selections must fail the manifest instead
    // of being silently trimmed to a smaller route list
    expect(parsePetSuitePackageManifestJson(JSON.stringify({
      ...v2,
      suite: {
        ...v2.suite,
        actionRoutes: {
          version: 1,
          routes: [
            createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'previous'),
            createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'idle'),
          ],
        },
      },
    }))).toBeNull();
  });

  it('preserves sanitized suite persona when a manifest explicitly contains it', () => {
    const v2 = createPetSuitePackageManifestFixture({ suiteName: 'Persona Pet' });

    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      ...v2,
      suite: {
        ...v2.suite,
        aiPersona: {
          identity: {
            name: '  小火花  ',
            avatarSrc: 'data:image/png;base64,AVATAR',
          },
          soul: { personality: " 温柔 \n" },
          speechStyle: { tone: ' 元气 ' },
          memorySummary: 'authorization: Bearer secret-token',
        },
      },
    }));

    expect(manifest?.suite.aiPersona).toMatchObject({
      identity: {
        name: '小火花',
        avatarSrc: 'data:image/png;base64,AVATAR',
      },
      soul: { personality: "温柔" },
      speechStyle: { tone: '元气' },
    });
    expect(manifest?.suite.aiPersona).not.toHaveProperty('memorySummary');
  });

  it('converts a legacy coreTraits persona in a supported v3 manifest to free text', () => {
    const v2 = createPetSuitePackageManifestFixture({ suiteName: 'Legacy Persona Pet' });
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      ...v2,
      suite: {
        ...v2.suite,
        aiPersona: {
          identity: { name: '小火花' },
          soul: { coreTraits: ['有点嘴硬；会装作不在意。', '你忙时会安静陪着。'] },
          speechStyle: { tone: '轻快' },
        },
      },
    }));

    expect(manifest?.suite.aiPersona?.soul.personality)
      .toBe('有点嘴硬；会装作不在意。\n你忙时会安静陪着。');
    expect(manifest?.suite.aiPersona?.soul).not.toHaveProperty('coreTraits');
  });

  it('keeps manifests without persona unchanged', () => {
    const manifest = parsePetSuitePackageManifestJson(
      serializePetSuitePackageManifest(
        createPetSuitePackageManifestFixture({ suiteName: 'Legacy Pet' }),
      ),
    );

    expect(manifest?.suite).not.toHaveProperty('aiPersona');
  });

  it('preserves a sanitized suite knowledge skill when a manifest contains it', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify(
      createPetSuitePackageManifestFixture({
        suiteName: 'Lore Pet',
        knowledgeSkill: {
          schemaVersion: 1,
          kind: 'lore',
          text: '# 星穹列车\n\n流萤的虚构经历。',
          source: '  作者手记 ',
          spoilerPolicy: 'mixed',
        },
      }),
    ));

    expect(manifest?.suite.knowledgeSkill).toEqual({
      schemaVersion: 1,
      kind: 'lore',
      text: '# 星穹列车\n\n流萤的虚构经历。',
      source: '作者手记',
      spoilerPolicy: 'mixed',
    });
  });

  it('keeps manifests without a knowledge skill unchanged', () => {
    const manifest = parsePetSuitePackageManifestJson(
      serializePetSuitePackageManifest(
        createPetSuitePackageManifestFixture({ suiteName: 'Legacy Pet' }),
      ),
    );

    expect(manifest?.suite).not.toHaveProperty('knowledgeSkill');
  });

  it('preserves a suite chat stage profile through manifest sanitizing', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify(
      createPetSuitePackageManifestFixture({
        suiteName: 'Stage Pet',
        chatStage: { schemaVersion: 1, scaleMultiplier: 1.25, offsetX: -0.15, offsetY: 0.1 },
      }),
    ));

    expect(manifest?.suite.chatStage).toEqual({
      schemaVersion: 1,
      scaleMultiplier: 1.25,
      offsetX: -0.15,
      offsetY: 0.1,
    });
  });

  it('keeps manifests without a chat stage profile unchanged', () => {
    const manifest = parsePetSuitePackageManifestJson(
      serializePetSuitePackageManifest(
        createPetSuitePackageManifestFixture({ suiteName: 'Legacy Pet' }),
      ),
    );

    expect(manifest?.suite).not.toHaveProperty('chatStage');
  });

  it.each([undefined, 'sway', 'future-style'])('uses default idle motion for a manifest style of %s', (idleMotionStyle) => {
    const fixture = createPetSuitePackageManifestFixture();
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      ...fixture,
      suite: { ...fixture.suite, idleMotionStyle },
    }));

    expect(manifest).not.toBeNull();
    expect(manifest?.suite).not.toHaveProperty('idleMotionStyle');
  });

  it('preserves vertical idle motion in the portable manifest', () => {
    const fixture = createPetSuitePackageManifestFixture();
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify({
      ...fixture,
      suite: { ...fixture.suite, idleMotionStyle: 'vertical' },
    }));

    expect(manifest?.suite.idleMotionStyle).toBe('vertical');
  });

  it('clamps out-of-range chat stage numbers instead of refusing the package', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify(
      createPetSuitePackageManifestFixture({
        chatStage: { schemaVersion: 1, scaleMultiplier: 9, offsetX: -4, offsetY: Number.NaN },
      }),
    ));

    expect(manifest).not.toBeNull();
    expect(manifest?.suite.chatStage).toEqual({
      schemaVersion: 1,
      scaleMultiplier: 2,
      offsetX: -1,
      offsetY: 0,
    });
  });

  it('drops structurally invalid chat stage profiles back to the identity default', () => {
    const manifest = parsePetSuitePackageManifestJson(JSON.stringify(
      createPetSuitePackageManifestFixture({
        chatStage: { schemaVersion: 3, scaleMultiplier: 1 } as never,
      }),
    ));

    expect(manifest).not.toBeNull();
    expect(manifest?.suite).not.toHaveProperty('chatStage');
  });

  it('rejects the manifest when a declared knowledge skill fails validation', () => {
    const invalidSkills = [
      { schemaVersion: 2, kind: 'lore', text: '档案。' },
      { schemaVersion: 1, kind: 'tool', text: 'rm -rf /' },
      { schemaVersion: 1, kind: 'lore', text: '' },
      { schemaVersion: 1, kind: 'lore', text: 'a'.repeat(50_001) },
    ] as unknown as PetKnowledgeSkill[];

    for (const knowledgeSkill of invalidSkills) {
      expect(parsePetSuitePackageManifestJson(JSON.stringify(
        createPetSuitePackageManifestFixture({ knowledgeSkill }),
      ))).toBeNull();
    }
  });

  it('rejects explicit invalid portable refs in group materials and gallery items', () => {
    // `user` refs and unknown asset ids are intentionally invalid here; the
    // cast keeps the fixture builders callable with the malformed payloads.
    const unsafeRefs = [
      { type: 'user', assetId: 'user:upload/working' },
      { type: 'package', assetId: 'missing' },
      { type: 'system', assetId: 'missing/system-asset' },
    ] as PetSuitePackageAssetRef[];

    for (const assetRef of unsafeRefs) {
      expect(parsePetSuitePackageManifestJson(JSON.stringify({
        ...createPetSuitePackageManifestFixture(),
        suite: {
          ...createPetSuitePackageManifestFixture().suite,
          actionGroups: {
            version: 2,
            groups: [
              createFixtureActionGroup({
                id: 'idle',
                stateGroupId: 'idle',
                slotRef: 'idle',
                materials: [createSingleMaterial(assetRef)],
                source: 'system',
                returnTarget: 'idle',
              }),
            ],
          },
        },
      }))).toBeNull();

      expect(parsePetSuitePackageManifestJson(JSON.stringify({
        ...createPetSuitePackageManifestFixture(),
        suite: {
          ...createPetSuitePackageManifestFixture().suite,
          galleryItems: [
            {
              id: 'gallery-working',
              name: 'Working',
              originalImageName: 'working.webp',
              userImageName: '',
              assetRef,
            },
          ],
        },
      }))).toBeNull();
    }
  });

  it('rejects unsafe manifests without producing partial data', () => {
    const base = createPetSuitePackageManifestFixture({ metadata: METADATA });
    const unsafeManifests = [
      null,
      { format: 'wrong', version: 2, suite: {}, assets: {} },
      { format: 'zpet', version: 1, suite: {}, assets: {} },
      { format: 'zpet', version: 2, suite: {}, assets: {} },
      {
        ...base,
        suite: {
          ...base.suite,
          appearanceRefs: { idle: { type: 'system', assetId: 'missing/system-asset' } },
        },
      },
      {
        ...base,
        assets: {
          idle: {
            path: '../idle.png',
            mime: 'image/png',
            size: 1024,
          },
        },
      },
      {
        ...base,
        assets: {
          idle: {
            path: 'assets/idle.jpg',
            mime: 'image/jpeg',
            size: 1024,
          },
        },
      },
      {
        ...base,
        assets: {
          idle: {
            path: 'assets/idle.WEBP',
            mime: 'image/png',
            size: 1024,
          },
        },
      },
      {
        ...base,
        suite: {
          ...base.suite,
          appearanceRefs: { idle: { type: 'package', assetId: 'missing' } },
        },
      },
      {
        ...base,
        assets: {
          idle: {
            path: 'assets/idle.webp',
            mime: 'image/webp',
            size: 0.4,
          },
        },
      },
      {
        ...base,
        suite: {
          ...base.suite,
          appearanceRefs: { idle: { type: 'package', assetId: '../idle' } },
        },
      },
    ];

    for (const manifest of unsafeManifests) {
      expect(parsePetSuitePackageManifestJson(JSON.stringify(manifest))).toBeNull();
    }
    expect(parsePetSuitePackageManifestJson('{')).toBeNull();
  });

  it('classifies v2 packages as requiring the offline upgrade path', () => {
    const legacyManifest = {
      ...createPetSuitePackageManifestFixture(),
      version: 2,
    };

    expect(diagnosePetSuitePackageManifest(JSON.stringify(legacyManifest))).toEqual({
      code: 'unsupported-version',
      version: 2,
    });
    expect(parsePetSuitePackageManifestJson(JSON.stringify(legacyManifest))).toBeNull();
  });

  it('diagnoses refused manifests with actionable issues', () => {
    const base = createPetSuitePackageManifestFixture();

    expect(diagnosePetSuitePackageManifest('{')).toEqual({ code: 'invalid-json' });
    expect(diagnosePetSuitePackageManifest('null')).toEqual({ code: 'invalid-manifest' });
    expect(diagnosePetSuitePackageManifest(JSON.stringify({
      ...base,
      format: 'z-pet-suite',
    }))).toEqual({ code: 'unsupported-format', format: 'z-pet-suite' });
    expect(diagnosePetSuitePackageManifest(JSON.stringify({
      ...base,
      version: 1,
    }))).toEqual({ code: 'unsupported-version', version: 1 });
    expect(diagnosePetSuitePackageManifest(JSON.stringify({
      ...base,
      suite: { ...base.suite, actionRoutes: undefined },
    }))).toEqual({ code: 'missing-action-routes' });
    expect(diagnosePetSuitePackageManifest(JSON.stringify({
      ...base,
      suite: {
        ...base.suite,
        actionTemplates: [{
          schemaVersion: 1,
          id: 'user/broken',
          display: { label: 'broken' },
          baseSlot: 'idle',
          motion: { effectPresets: ['missing-preset'], playbackType: 'once', motionCycleMs: 900 },
        }],
      },
    }))).toMatchObject({ code: 'invalid-action-templates' });
    expect(diagnosePetSuitePackageManifest(JSON.stringify({
      ...base,
      suite: {
        ...base.suite,
        actionRoutes: createSanitizedFixtureActionRoutes([
          createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'missing-group' }, 'previous'),
        ]),
      },
    }))).toEqual({ code: 'route-dangling-group', routeId: 'route:pet-click.body', actionGroupId: 'missing-group' });
    expect(diagnosePetSuitePackageManifest(JSON.stringify({
      ...base,
      suite: {
        ...base.suite,
        actionRoutes: {
          version: 1,
          routes: [
            createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'previous'),
            createFixtureActionRoute('pet-click.body', { type: 'single', actionGroupId: 'idle' }, 'idle'),
          ],
        },
      },
    }))).toEqual({ code: 'invalid-manifest' });
  });

  it.each([[7, 291, 292], [6, 249, 250]])('rejects cues at the duration boundary for %i real frames', async (frames, before, past) => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as PetSuitePackageManifest;
    const gift = manifest.suite.clips!.gift;
    if (frames === 6) {
      gift.pages.pop();
      gift.frameCount = frames;
      delete entries[manifest.assets['gift-1'].path];
      delete manifest.assets['gift-1'];
    }
    const group = manifest.suite.actionGroups.groups[1];
    const binding = { materialId: 'open-gift', clipId: 'gift' };
    const lineCue = { atMs: before, text: '准备好啦。' };
    const descriptionCue = { atMs: before, description: '小橘打开礼物。' };
    group.lines = [{ trigger: 'scheduler.free-activity', ...binding, cues: [lineCue] }];
    group.descriptions = [{ ...binding, cues: [descriptionCue] }];
    const validate = () => {
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
      return validatePetSuiteClipPackage(entries);
    };
    expect(sanitizePetSuitePackageManifest(manifest)?.suite.actionGroups.groups[1]).toMatchObject({
      lines: group.lines, descriptions: group.descriptions,
    });
    expect(await validate()).toMatchObject({ ok: true });

    for (const [field, cue] of [['lines', lineCue], ['descriptions', descriptionCue]] as const) {
      cue.atMs = past;
      const issue = { code: 'invalid-action-text', path: `suite.actionGroups.groups[1].${field}[0].cues[0].atMs` };
      expect(sanitizePetSuitePackageManifest(manifest)).toBeNull();
      expect(await validate()).toEqual({ ok: false, issue });
      expect(diagnosePetSuitePackageManifest(JSON.stringify(manifest))).toEqual({
        ...issue, actionGroupId: 'break', materialId: 'open-gift',
      });
      cue.atMs = before;
    }
  });

  it('identifies the exact invalid glyph, field and material in a clip package', async () => {
    const entries = createPetSuiteClipPackageFixture();
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    const group = manifest.suite.actionGroups.groups[1];
    for (const { points, issue } of revealFixture.cases) {
      const cue = { ...revealFixture.cue, revealPoints: points };
      group.lines = [{ trigger: 'scheduler.free-activity', materialId: 'open-gift', clipId: 'gift', cues: [
        { atMs: 0, text: '开场' }, cue,
      ] }];
      const json = JSON.stringify(manifest);
      entries['manifest.json'] = strToU8(json);
      const result = await validatePetSuiteClipPackage(entries);
      if (!issue) {
        expect(result.ok).toBe(true);
        expect(sanitizePetSuitePackageManifest(manifest)?.suite.actionGroups.groups[1].lines).toMatchObject([
          { cues: [{ atMs: 0 }, { ...cue, text: cue.text.trim() }] },
        ]);
        continue;
      }
      const path = `suite.actionGroups.groups[1].lines[0].cues[1].${issue}`;
      expect(result).toEqual({ ok: false, issue: { code: 'invalid-action-text', path } });
      expect(diagnosePetSuitePackageManifest(json)).toEqual({
        code: 'invalid-action-text', actionGroupId: 'break', materialId: 'open-gift', path,
      });
    }
  });

  it.each([3, 4] as const)('rejects malformed v%i text fields and dangling conditions without throwing', async (version) => {
    const entries = createPetSuiteClipPackageFixture(version);
    const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as PetSuitePackageManifest;
    const group = manifest.suite.actionGroups.groups[1];
    const still = { trigger: 'scheduler.free-activity', materialId: 'hold-gift', text: '给你。' };
    const cue = { trigger: 'scheduler.free-activity', materialId: 'open-gift', clipId: 'gift', cues: [{ atMs: 10, text: '打开啦。' }] };
    const malformed = [null, {}, true, '', [null], [{ ...still, materialId: 'missing' }],
      [{ ...still, touch: 'single' }], [{ ...still, trigger: 'pet-hover' }], [{ ...still, probability: 1 }],
      [{ ...cue, clipId: 'yawn' }], [{ ...cue, materialId: 'hold-gift' }],
      [{ ...cue, cues: [{ atMs: 1, text: '一句' }, { atMs: 1, text: '又一句' }] }],
    ];
    if (version === 3) malformed.push([cue]);
    for (const input of malformed) {
      Object.assign(group, { lines: input });
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
      expect(sanitizePetSuitePackageManifest(manifest)).toBeNull();
      expect(await validatePetSuiteClipPackage(entries)).toMatchObject({
        ok: false, issue: { code: 'invalid-action-text', path: expect.stringContaining('.groups[1].lines') },
      });
    }

    Object.assign(group, { lines: [still], descriptions: [{ materialId: 'hold-gift', description: '拿着礼物。' }] });
    entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    expect(await validatePetSuiteClipPackage(entries)).toMatchObject({ ok: true });
  });
});
