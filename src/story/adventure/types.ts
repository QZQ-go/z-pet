import type { AiPetEmotion } from '../../ai/ai-chat-events';

export type AdventureLocation = 'square' | 'inn' | 'bakery' | 'landing';
export type AdventureNpcId = 'innkeeper' | 'baker' | 'ferrykeeper';
export type AdventureActionKind = 'chat' | 'travel' | 'inspect' | 'talk' | 'request' | 'help' | 'buy' | 'use' | 'rest' | 'ask-boatman' | 'wait' | 'prepare-night' | 'finish-night';

export type AdventurePhase = 'dusk' | 'night' | 'ended';
export type AdventurePendingEvent = {
  id: 'ferrykeeper-return';
  label: string;
  description: string;
  location: 'landing';
  npcId: 'ferrykeeper';
};
export type AdventureControl = {
  id: string;
  label: string;
  description?: string;
  action: AdventureAction;
};

/** The model interprets intent; it never supplies a state patch or a reward. */
export type AdventureAction = {
  kind: AdventureActionKind;
  target?: string;
  topic?: string;
  approach?: string;
};

export type AdventureEnding = {
  id: 'first-light' | 'shared-light' | 'shared-support' | 'quiet-night';
  title: string;
  text: string;
};

export type AdventureWorld = {
  version: 2;
  /** Absent only in saves predating discovery-scoped identities. */
  knowledgeVersion?: 1;
  /** Absent in saves where rest immediately completed the chapter. */
  progressionVersion?: 1;
  storyId: 'windbell-first-light';
  location: AdventureLocation;
  coins: number;
  inventory: string[];
  knownFactIds: string[];
  visited: AdventureLocation[];
  flags: string[];
  actionHistory: AdventureAction[];
  /** Rebuilt from verified history, never from the wall clock or conversation count. */
  phase: AdventurePhase;
  pendingEvent?: AdventurePendingEvent;
  ending?: AdventureEnding;
};

/** This goes ONLY to the separate NPC request, never the companion request. */
export type AdventureEncounter = {
  id: AdventureNpcId;
  name: string;
  context: string;
  allowedFacts: string[];
};

export type AdventureResolution = {
  world: AdventureWorld;
  accepted: boolean;
  changed: boolean;
  observation: string;
  npc?: AdventureEncounter;
  emotion?: AiPetEmotion;
};

export type AdventureView = {
  title: string;
  locationLabel: string;
  phaseLabel: string;
  pendingEvent?: AdventurePendingEvent;
  controls: AdventureControl[];
  objective: string;
  scene: string;
  knownFacts: string[];
  inventory: string[];
  coins: number;
  map: { id: AdventureLocation; label: string; visited: boolean; current: boolean }[];
  suggestions: string[];
  ending?: AdventureEnding;
};

export type AdventurePurpose = 'planner' | 'world' | 'companion';
export type AdventureResponderFactory = (purpose?: AdventurePurpose) => Promise<import('../../chat/pet-chat-reply-controller').PetChatResponder>;
export type AdventureMessage = {
  id: string;
  role: 'user' | 'assistant';
  kind: 'opening' | 'dialogue' | 'observation' | 'npc';
  speaker?: string;
  text: string;
};
export type AdventureTurnCallbacks = {
  signal: AbortSignal;
  onPhase?: (phase: AdventurePurpose) => void;
  onFeedback?: (event: import('../../ai/ai-chat-events').AiChatEvent) => void;
  onText?: (text: string) => void;
};
