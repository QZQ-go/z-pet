// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPetAppearanceConfig, type PetAppearanceConfig, resolveAssetForSlot } from '../asset-store/pet-appearance';
import type { PetRuntimeActionGroup, PetRuntimeRestConfig } from './pet-runtime-contract';
import type { PhysicalPoint } from '../shell/pet-window';

function createRuntimeHarness() {
  document.body.innerHTML = `
    <div class="pet-stage pet--idle">
      <button class="pet-card pet-card--front-visible" type="button">
        <div class="pet-card__flip-layer">
          <span class="pet-card__face pet-card__face--front">
            <img class="pet-image pet-card__image pet-card__image--front" alt="pet" src="/idle.png" />
          </span>
          <span class="pet-card__face pet-card__face--back">
            <img class="pet-image pet-card__image pet-card__image--back" alt="pet" src="/idle.png" />
          </span>
        </div>
      </button>
    </div>
  `;

  const stage = document.body.querySelector<HTMLElement>('.pet-stage');
  const card = document.body.querySelector<HTMLElement>('.pet-card');
  const image = document.body.querySelector<HTMLImageElement>('.pet-card__image--front');
  const frontFace = document.body.querySelector<HTMLElement>('.pet-card__face--front');
  const backFace = document.body.querySelector<HTMLElement>('.pet-card__face--back');

  if (!stage || !card || !image || !frontFace || !backFace) {
    throw new Error('Failed to create runtime harness');
  }

  vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
    x: 20,
    y: 30,
    width: 120,
    height: 160,
    top: 30,
    right: 140,
    bottom: 190,
    left: 20,
    toJSON: () => ({}),
  });

  const controlSurface = {
    hasActivePointerGesture: vi.fn(() => false),
    isContextMenuOpen: vi.fn(() => false),
    isResizeEditing: vi.fn(() => false),
    consumeSuppressedClick: vi.fn(() => false),
    syncPointerProtection: vi.fn(),
  };

  const windowController = {
    setInteractiveCalls: [] as boolean[],
    cursorPosition: null as PhysicalPoint | null,
    windowOuterPosition: { x: 0, y: 0 },
    scaleFactor: 1,
    async setInteractive(interactive: boolean): Promise<void> {
      this.setInteractiveCalls.push(interactive);
    },
    async getCursorPosition(): Promise<PhysicalPoint | null> {
      return this.cursorPosition;
    },
    async getWindowOuterPosition(): Promise<PhysicalPoint | null> {
      return this.windowOuterPosition;
    },
    async getScaleFactor(): Promise<number> {
      return this.scaleFactor;
    },
  };

  return {
    stage,
    card,
    image,
    frontFace,
    backFace,
    controlSurface,
    hitTester: {
      async isInteractiveAt(): Promise<boolean> {
        return false;
      },
    },
    windowController,
  };
}

function createAppearance(overrides: Partial<Record<'idle' | 'working' | 'free-activity' | 'feedback-head-pat' | 'feedback-shy' | 'feedback-phone-call', string>> = {}) {
  return createDefaultPetAppearanceConfig({
    idle: overrides.idle ?? '/idle.png',
    working: overrides.working ?? '/working.png',
    'free-activity': overrides['free-activity'] ?? '/free-activity.webp',
    'feedback-head-pat': overrides['feedback-head-pat'] ?? '/feedback-head-pat.webp',
    'feedback-shy': overrides['feedback-shy'] ?? '/feedback-shy.webp',
    'feedback-phone-call': overrides['feedback-phone-call'] ?? '/feedback-phone-call.webp',
  });
}

function createFreeActivityGroup(): PetRuntimeActionGroup {
  const material = {
    id: 'free-activity-material',
    src: '/free-activity.webp',
    enabled: true,
    isLegacySingleMaterial: true,
  };
  return {
    id: 'free-activity',
    slot: 'free-activity',
    editable: {
      durationMs: 5_000,
      selectedAppliedActionId: null,
    },
    materialPool: {
      actionGroupId: 'free-activity',
      coverMaterial: material,
      enabledMaterials: [material],
      materials: [material],
      usesLegacySingleMaterial: true,
    },
    resolvedVisual: {
      src: '/free-activity.webp',
      hitTestSrc: '/free-activity.webp',
      assetKey: 'free-activity',
    },
    summary: {
      stateGroupId: 'free-activity',
      selectedTemplateFailureReason: null,
      runtimeSelectedAppliedActionId: null,
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.unmock('./pet-scheduler');
  vi.unmock('./pet-orchestrator');
  vi.unmock('../asset-store/pet-image-manager');
});

describe('pet-runtime boundary composition', () => {
  it('applies scheduler free-activity intents through orchestrator plans and image-manager snapshots', async () => {
    const harness = createRuntimeHarness();
    const appearance = createAppearance();
    const freeActivityGroup = createFreeActivityGroup();
    type SchedulerIntent =
      | { type: 'request-enter-free-activity'; actionGroupId: string }
      | { type: 'request-return' };

    let onIntent!: (intent: SchedulerIntent) => void;

    const scheduler = {
      refresh: vi.fn(),
      interrupt: vi.fn(),
      interruptAndReturn: vi.fn(),
      updateConfig: vi.fn((_restConfig: PetRuntimeRestConfig) => undefined),
    };
    const orchestrator = {
      getMode: vi.fn(() => 'idle' as const),
		  getCurrentAppliedAction: vi.fn(() => null),
      handleIntent: vi.fn((intent: { type: 'scheduler-enter-free-activity'; appliedActionId?: string; completion?: 'idle' | 'previous' } | { type: 'scheduler-return' } | { type: 'toggle-working' }) => {
        if (intent.type === 'scheduler-enter-free-activity') {
          return {
            from: 'idle' as const,
            to: 'free-activity' as const,
            visualSlot: 'free-activity' as const,
            animateFlip: true,
            returnTo: 'idle' as const,
				appliedAction: null,
          };
        }

        return {
          from: 'free-activity' as const,
          to: 'idle' as const,
          visualSlot: 'idle' as const,
          animateFlip: true,
          returnTo: null,
			appliedAction: null,
        };
      }),
    };

    vi.doMock('./pet-scheduler', () => ({
      createPetScheduler: vi.fn((options: { onIntent: (intent: SchedulerIntent) => void }) => {
        onIntent = options.onIntent;
        return scheduler;
      }),
    }));
    vi.doMock('./pet-orchestrator', () => ({
      createPetOrchestrator: vi.fn(() => orchestrator),
    }));
    vi.doMock('../asset-store/pet-image-manager', () => ({
      createPetImageManager: vi.fn(({ appearance: currentAppearance }: { appearance: PetAppearanceConfig }) => ({
        updateAppearance: vi.fn(),
        getAppearance: vi.fn(() => currentAppearance),
        resolveSnapshot: vi.fn((slot: 'idle' | 'working' | 'free-activity') => {
          const asset = resolveAssetForSlot(currentAppearance, slot);
          return {
            slot,
            assetKey: asset.key,
            src: asset.src,
            hitTestSrc: asset.hitTestSrc,
          };
        }),
      })),
    }));

    const { createPetRuntime } = await import('./pet-runtime');
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: { mode: 'idle' },
      appearance,
      actionGroups: [freeActivityGroup],
      freeActivityActionGroups: [freeActivityGroup],
    });

    runtime.attach();
    expect(scheduler.refresh).toHaveBeenCalledTimes(1);

    onIntent({ type: 'request-enter-free-activity', actionGroupId: 'free-activity' });

    expect(orchestrator.handleIntent).toHaveBeenCalledWith({ type: 'scheduler-enter-free-activity', appliedActionId: null, completion: undefined });
    expect(harness.stage.className).toBe('pet-stage pet--free-activity');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(harness.backFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/free-activity.webp');
  });

  it('keeps update-appearance on the runtime contract while routing rerenders through the image manager', async () => {
    const harness = createRuntimeHarness();
    const initialAppearance = createAppearance();
    const nextAppearance = createAppearance({ idle: '/custom-idle.png' });
    let currentAppearance = initialAppearance;
    const updateAppearance = vi.fn((appearance: PetAppearanceConfig) => {
      currentAppearance = appearance;
    });
    const resolveSnapshot = vi.fn((slot: 'idle' | 'working' | 'free-activity') => {
      const asset = resolveAssetForSlot(currentAppearance, slot);
      return {
        slot,
        assetKey: asset.key,
        src: asset.src,
        hitTestSrc: asset.hitTestSrc,
      };
    });

    vi.doMock('./pet-scheduler', () => ({
      createPetScheduler: vi.fn(() => ({
        refresh: vi.fn(),
        interrupt: vi.fn(),
        interruptAndReturn: vi.fn(),
        updateConfig: vi.fn(),
      })),
    }));
    vi.doMock('./pet-orchestrator', () => ({
      createPetOrchestrator: vi.fn(() => ({
        getMode: vi.fn(() => 'idle' as const),
			getCurrentAppliedAction: vi.fn(() => null),
        handleIntent: vi.fn(() => ({
          from: 'idle' as const,
          to: 'idle' as const,
          visualSlot: 'idle' as const,
          animateFlip: true,
          returnTo: null,
			appliedAction: null,
        })),
      })),
    }));
    vi.doMock('../asset-store/pet-image-manager', () => ({
      createPetImageManager: vi.fn(() => ({
        updateAppearance,
        getAppearance: vi.fn(() => currentAppearance),
        resolveSnapshot,
      })),
    }));

    const { createPetRuntime } = await import('./pet-runtime');
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: { mode: 'idle' },
      appearance: initialAppearance,
    });

    await runtime.dispatch({ type: 'update-appearance', appearance: nextAppearance });

    expect(updateAppearance).toHaveBeenCalledWith(nextAppearance);
    expect(resolveSnapshot).toHaveBeenLastCalledWith('idle');
    expect(harness.frontFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/custom-idle.png');
    expect(harness.backFace.querySelector<HTMLImageElement>('.pet-image')?.getAttribute('src')).toBe('/custom-idle.png');
  });

  it('routes interrupt-rest-cycle through the scheduler instead of hardcoded return logic', async () => {
    const harness = createRuntimeHarness();
    const scheduler = {
      refresh: vi.fn(),
      interrupt: vi.fn(),
      interruptAndReturn: vi.fn(),
      updateConfig: vi.fn(),
    };
    const orchestrator = {
      getMode: vi.fn(() => 'free-activity' as const),
		  getCurrentAppliedAction: vi.fn(() => null),
      handleIntent: vi.fn(() => ({
        from: 'free-activity' as const,
        to: 'idle' as const,
        visualSlot: 'idle' as const,
        animateFlip: true,
        returnTo: null,
			appliedAction: null,
      })),
    };

    vi.doMock('./pet-scheduler', () => ({
      createPetScheduler: vi.fn(() => scheduler),
    }));
    vi.doMock('./pet-orchestrator', () => ({
      createPetOrchestrator: vi.fn(() => orchestrator),
    }));

    const { createPetRuntime } = await import('./pet-runtime');
    const runtime = createPetRuntime({
      stage: harness.stage,
      card: harness.card,
      image: harness.image,
      frontFace: harness.frontFace,
      backFace: harness.backFace,
      controlSurface: harness.controlSurface,
      hitTester: harness.hitTester,
      windowController: harness.windowController,
      state: { mode: 'free-activity' },
      appearance: createAppearance(),
    });

    await runtime.dispatch({ type: 'interrupt-rest-cycle' });

    expect(scheduler.interrupt).toHaveBeenCalledTimes(1);
    expect(orchestrator.handleIntent).toHaveBeenCalledWith({ type: 'scheduler-return' });
  });

	it('keeps the phone-call pose active when the renderer reports the once-action completed', async () => {
		const harness = createRuntimeHarness();
		const appearance = createAppearance();
		let runtimeActionComplete: ((appliedAction: {
			reviewActionId: string;
			mode: 'feedback-phone-call';
		}) => void) | undefined;
		let currentMode: 'idle' | 'feedback-phone-call' = 'idle';
		let currentAppliedAction: {
			reviewActionId: string;
			mode: 'feedback-phone-call';
			triggerType: 'manual';
			label: string;
			effectPresets: readonly ['alert-pop', 'scale-pulse'];
			playbackMode: 'once';
			definition: {
				schemaVersion: 1;
				id: 'expression-pop';
				display: { label: string; description: string };
				baseSlot: 'feedback-phone-call';
				motion: {
					effectPresets: readonly ['alert-pop', 'scale-pulse'];
					motionCycleMs: 1200;
					playbackType: 'once';
				};
				notes: string;
			};
		} | null = null;

		const feedbackPhoneCallAction = {
			reviewActionId: 'expression-pop',
			mode: 'feedback-phone-call' as const,
			triggerType: 'manual' as const,
			label: '弹起回落',
			effectPresets: ['alert-pop', 'scale-pulse'] as const,
			playbackMode: 'once' as const,
			definition: {
				schemaVersion: 1 as const,
				id: 'expression-pop' as const,
				display: { label: '弹起回落', description: '测试用动作。' },
				baseSlot: 'feedback-phone-call' as const,
				motion: {
					effectPresets: ['alert-pop', 'scale-pulse'] as const,
					motionCycleMs: 1200 as const,
					playbackType: 'once' as const,
				},
				notes: '测试用动作。',
			},
		};

		vi.doMock('./pet-scheduler', () => ({
			createPetScheduler: vi.fn(() => ({
				refresh: vi.fn(),
				interrupt: vi.fn(),
				interruptAndReturn: vi.fn(),
				updateConfig: vi.fn(),
			})),
		}));
		vi.doMock('./pet-runtime-renderer', () => ({
			createPetRuntimeRenderer: vi.fn((options: {
				resolveLivePlaybackMode: (appliedAction: typeof currentAppliedAction) => 'once' | 'loop' | null;
				render: (input: { mode: 'idle' | 'feedback-phone-call'; appliedAction?: typeof currentAppliedAction }) => void;
			}) => {
				return {
					shouldAnimateFlip: () => true,
					render: vi.fn(({ mode, appliedAction }: { mode: 'idle' | 'feedback-phone-call'; appliedAction?: typeof currentAppliedAction }) => {
						options.resolveLivePlaybackMode(appliedAction ?? null);
						currentMode = mode;
						currentAppliedAction = appliedAction ?? null;
						harness.stage.className = `pet-stage pet--${mode}`;
					}),
				};
			}),
		}));
		vi.doMock('./pet-motion-lifecycle', () => ({
			createPetMotionLifecycle: vi.fn((options: {
				onAppliedActionComplete: typeof runtimeActionComplete;
			}) => {
				runtimeActionComplete = options.onAppliedActionComplete;

				return {
					syncAppliedAction: vi.fn(),
					resolveLivePlaybackMode: vi.fn((appliedAction: typeof currentAppliedAction) => appliedAction?.playbackMode ?? null),
					clear: vi.fn(),
				};
			}),
		}));
		vi.doMock('./pet-orchestrator', () => ({
			createPetOrchestrator: vi.fn(() => ({
				getMode: vi.fn(() => currentMode),
				getCurrentAppliedAction: vi.fn(() => currentAppliedAction),
				handleIntent: vi.fn((intent: { type: 'user-feedback'; target: 'feedback-phone-call' } | { type: 'scheduler-return' }) => {
					if (intent.type === 'user-feedback') {
						currentMode = 'feedback-phone-call';
						currentAppliedAction = feedbackPhoneCallAction;
						return {
							from: 'idle' as const,
							to: 'feedback-phone-call' as const,
							visualSlot: 'feedback-phone-call' as const,
							animateFlip: true,
							returnTo: 'idle' as const,
							appliedAction: feedbackPhoneCallAction,
						};
					}

					currentMode = 'idle';
					currentAppliedAction = null;
					return {
						from: 'feedback-phone-call' as const,
						to: 'idle' as const,
						visualSlot: 'idle' as const,
						animateFlip: true,
						returnTo: null,
						appliedAction: null,
					};
				}),
			})),
		}));

		const { createPetRuntime } = await import('./pet-runtime');
		const runtime = createPetRuntime({
			stage: harness.stage,
			card: harness.card,
			image: harness.image,
			frontFace: harness.frontFace,
			backFace: harness.backFace,
			controlSurface: harness.controlSurface,
			hitTester: harness.hitTester,
			windowController: harness.windowController,
			state: { mode: 'idle' },
			appearance,
		});

		await runtime.dispatch({ type: 'open-context-menu-pose' });
		expect(harness.stage.className).toBe('pet-stage pet--feedback-phone-call');

		runtimeActionComplete?.(feedbackPhoneCallAction);
		expect(harness.stage.className).toBe('pet-stage pet--feedback-phone-call');
	});
});
