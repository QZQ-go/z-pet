export const PET_PRESENCE_COMMAND_EVENT = "z-pet://presence/command";

export type PetPresenceCommand = "show" | "hide";

export interface PetPresenceCommandPayload {
	command: PetPresenceCommand;
	targetPresence: "chatDocked" | "desktop";
	source: "system-presence";
	reason?: string;
}

export function isPetPresenceCommandPayload(
	value: unknown,
): value is PetPresenceCommandPayload {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	const candidate = value as Partial<PetPresenceCommandPayload>;
	return (
		(candidate.command === "show" || candidate.command === "hide")
		&& (
			candidate.targetPresence === "chatDocked"
			|| candidate.targetPresence === "desktop"
		)
		&& candidate.source === "system-presence"
	);
}
