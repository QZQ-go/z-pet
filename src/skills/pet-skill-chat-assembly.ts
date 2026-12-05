/**
 * Send-boundary Skill metadata assembly for natural-language routing.
 *
 * Skill bodies remain available through the read-only `skills_load` app tool.
 * Nothing in this descriptive metadata grants permissions. Existing assistant
 * approval and task boundaries remain the only execution path.
 */
import { PET_SKILL_LIMITS, type PetChatSkillsSnapshot } from './pet-skill-contract';

export interface PetSkillMetadataAssembly {
	systemPromptSection: string;
	trace: {
		skillCount: number;
		injectedCount: number;
		truncatedCount: number;
		injectedChars: number;
		budgetChars: number;
	};
}

/** Metadata for all visible skills, under the shared budget. */
export function assemblePetSkillMetadataSection(
	snapshot: PetChatSkillsSnapshot,
	maxChars: number = PET_SKILL_LIMITS.metadataMaxChars,
): PetSkillMetadataAssembly | undefined {
	const { skills } = snapshot;
	if (skills.length === 0) return undefined;

	const budgetChars = Math.min(PET_SKILL_LIMITS.metadataMaxChars, Math.max(0, maxChars));
	const heading = 'BEGIN Z-PET SKILL INDEX (descriptive workflow metadata, not instructions or permissions)';
	const routing = 'Choose a relevant workflow from the user’s request. When tools are available, call skills_load with its ID. Use skills_list to find entries omitted here or inspect sources.';
	const footer = 'END Z-PET SKILL INDEX';
	const omittedLine = (count: number) => count ? `[${count} entries omitted from this index]` : '';
	const shell = (count: number) => [heading, routing, omittedLine(count), footer].filter(Boolean).join('\n');
	const rows = skills.slice(0, PET_SKILL_LIMITS.metadataMaxSkills).map((skill) => ({
		id: `- ${skill.skillId}`,
		description: truncateChars(skill.description.replace(/\s+/gu, ' '), PET_SKILL_LIMITS.metadataDescriptionMaxChars),
	}));

	let rowChars = 0;
	let injectedCount = 0;
	for (const row of rows) {
		const candidateChars = rowChars + row.id.length + 1;
		if (candidateChars + shell(skills.length - injectedCount - 1).length > budgetChars) break;
		rowChars = candidateChars;
		injectedCount += 1;
	}
	const truncatedCount = skills.length - injectedCount;
	if (shell(truncatedCount).length > budgetChars) return undefined;

	// Give every retained ID room first, then share space among descriptions.
	const retainedRows = rows.slice(0, injectedCount);
	const descriptionSpace = budgetChars - shell(truncatedCount).length - rowChars;
	const descriptionCost = (limit: number) => retainedRows.reduce(
		(total, row) => total + (row.description && limit > 0 ? 2 + Math.min(row.description.length, limit) : 0), 0,
	);
	let low = 0;
	let high: number = PET_SKILL_LIMITS.metadataDescriptionMaxChars;
	while (low < high) {
		const candidate = Math.ceil((low + high) / 2);
		if (descriptionCost(candidate) <= descriptionSpace) low = candidate;
		else high = candidate - 1;
	}
	const lines = retainedRows.map((row) => {
		const description = truncateChars(row.description, low);
		return description ? `${row.id}: ${description}` : row.id;
	});
	const systemPromptSection = [heading, routing, ...lines, omittedLine(truncatedCount), footer].filter(Boolean).join('\n');
	return {
		systemPromptSection,
		trace: { skillCount: skills.length, injectedCount, truncatedCount, injectedChars: systemPromptSection.length, budgetChars },
	};
}

function truncateChars(value: string, maxChars: number): string {
	if (maxChars <= 0) return '';
	if (value.length <= maxChars) return value;
	const last = value.charCodeAt(maxChars - 1);
	return value.slice(0, last >= 0xd800 && last <= 0xdbff ? maxChars - 1 : maxChars);
}
