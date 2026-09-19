import { NPCS } from './content';
import type { AdventureNpcId, AdventureWorld } from './types';

export function knowsAdventureNpc(world: AdventureWorld, id: AdventureNpcId): boolean {
  return world.knownFactIds.includes(`${id}-introduced`);
}

export function adventureNpcLabel(world: AdventureWorld, id: AdventureNpcId): string {
  return knowsAdventureNpc(world, id) ? NPCS[id].name : NPCS[id].unknownLabel;
}

/** One public naming policy for scenes, facts, controls and model context.
 * The authored catalog can use stable names without granting player knowledge. */
export function adventurePublicText(world: AdventureWorld, text: string): string {
  for (const id of Object.keys(NPCS) as AdventureNpcId[]) {
    if (!knowsAdventureNpc(world, id)) text = text.split(NPCS[id].name).join(NPCS[id].unknownLabel);
  }
  return text;
}

/** Old generated narration is not a source for identities. Keep it in the save,
 * but do not feed a premature name back into subsequent model requests. */
export function hasUndiscoveredAdventureName(world: AdventureWorld, text: string): boolean {
  return (Object.keys(NPCS) as AdventureNpcId[]).some((id) => !knowsAdventureNpc(world, id) && text.includes(NPCS[id].name));
}
