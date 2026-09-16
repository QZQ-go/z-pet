import type { AiPetEmotion } from '../../ai/ai-chat-events';

export type AdventureLocation = 'square' | 'inn' | 'bakery' | 'landing';
export type AdventureNpcId = 'innkeeper' | 'baker' | 'ferrykeeper';
export type AdventureActionKind = 'chat' | 'travel' | 'inspect' | 'talk' | 'request' | 'help' | 'buy' | 'use' | 'rest';

/** The model interprets intent; it never supplies a state patch or a reward. */
export type AdventureAction = {
  kind: AdventureActionKind;
  target?: string;
  topic?: string;
  approach?: string;
};

export type AdventureEnding = {
  id: 'first-light' | 'shared-light' | 'quiet-night';
  title: string;
  text: string;
};

export type AdventureWorld = {
  version: 2;
  storyId: 'windbell-first-light';
  location: AdventureLocation;
  coins: number;
  inventory: string[];
  knownFactIds: string[];
  visited: AdventureLocation[];
  flags: string[];
  actionHistory: AdventureAction[];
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
