import {
	findPetActionRevealPointIssue,
	isPetActionLineBubblePlacement,
	normalizePetActionText,
	petActionCueEndMs,
	PET_ACTION_DESCRIPTION_MAX_CODE_POINTS,
	PET_ACTION_LINE_MAX_CODE_POINTS,
	PET_ACTION_LINE_MAX_COUNT,
	sanitizePetActionLine,
	type PetActionDescription,
	type PetActionLine,
	type PetActionLineCue,
} from '../suite/pet-action-lines';

interface TextMaterial {
	id: string;
	label: string;
	clipId?: string;
	durationMs?: number;
}

export interface ActionLineValidationError {
	path: string;
	message: string;
}

export function validateCueAlignment(cue: PetActionLineCue, endMs: number): ActionLineValidationError | undefined {
	const issue = findPetActionRevealPointIssue(cue, endMs);
	if (!issue) return;
	const path = issue.replace(/\[(\d+)\]/g, '.$1');
	const message = issue.endsWith('.atMs')
		? '字的时点须在本句内按先后排列，请移动或移除时点。'
		: '无法确定原来的字，请重新指定或移除时点。';
	return { path, message };
}

/** Report the input to fix without discarding a partially written draft. */
function validateEntries(
	entries: readonly (PetActionLine | PetActionDescription)[],
	materials: readonly TextMaterial[],
	field: 'lines' | 'descriptions',
): ActionLineValidationError[] {
	const errors: ActionLineValidationError[] = [];
	const isLine = field === 'lines';
	const limit = isLine ? PET_ACTION_LINE_MAX_CODE_POINTS : PET_ACTION_DESCRIPTION_MAX_CODE_POINTS;
	const label = isLine ? '台词' : '描述';
	const unique = new Set<string>();
	let count = 0;
	function validateText(text: string, path: string) {
		if (normalizePetActionText(text, limit)) return true;
		const message = !text.trim() ? `请填写${label}。`
			: [...text.trim()].length > limit ? `${label}最多 ${limit} 个字。`
			: `${label}只能写一行，请去掉换行和控制字符。`;
		errors.push({ path, message });
		return false;
	}
	entries.forEach((entry, index) => {
		const path = `${field}.${index}`;
		const material = materials.find(item => item.id === entry.materialId);
		if (entry.materialId !== undefined && !material) {
			errors.push({ path: path + '.materialId', message: '请选择这个动作组内的素材。' });
		}
		if (!('text' in entry)) {
			const key = JSON.stringify([entry.materialId, 'clipId' in entry ? entry.clipId : null]);
			if (unique.has(key)) errors.push({ path: path + '.materialId', message: `这份素材已有${label}，请在原条目修改。` });
			unique.add(key);
		}
		const size = 'cues' in entry ? entry.cues.length : 1;
		if (count <= PET_ACTION_LINE_MAX_COUNT && count + size > PET_ACTION_LINE_MAX_COUNT) {
			const excess = 'cues' in entry ? `.cues.${PET_ACTION_LINE_MAX_COUNT - count}` : '';
			errors.push({
				path: path + excess + (isLine ? '.text' : '.description'),
				message: `每组最多 ${PET_ACTION_LINE_MAX_COUNT} 条${label}，包括短片中的内容。`,
			});
		}
		count += size;
		if ('text' in entry) {
			if (!entry.trigger) errors.push({ path: path + '.trigger', message: '请选择触发方式。' });
			if (validateText(entry.text, path + '.text') && entry.trigger && !sanitizePetActionLine(entry)) {
				errors.push({ path: path + '.trigger', message: '请检查触发方式和触摸次数。' });
			}
			return;
		}
		if ('description' in entry) {
			validateText(entry.description, path + '.description');
			return;
		}
		if (!material?.clipId || material.clipId !== entry.clipId) {
			errors.push({ path: path + '.clipId', message: '绑定的短片已变化，请重新打开素材。' });
		}
		if (!entry.cues.length) errors.push({ path: path + '.cues', message: '请添加一个时间点或移除空的序列。' });
		const beforeCues = errors.length;
		entry.cues.forEach((cue, cueIndex) => {
			const cuePath = `${path}.cues.${cueIndex}`;
			if (!Number.isSafeInteger(cue.atMs) || cue.atMs < 0 || (cueIndex && cue.atMs <= entry.cues[cueIndex - 1].atMs)) {
				errors.push({ path: cuePath + '.atMs', message: '请按先后顺序填写毫秒数，时间点不能重复。' });
			} else if (material?.durationMs !== undefined && cue.atMs >= material.durationMs) {
				errors.push({ path: cuePath + '.atMs', message: '请选择短片结束前的画面。' });
			}
			if ('text' in cue) {
				validateText(cue.text, cuePath + '.text');
				if ('bubblePlacement' in cue && !isPetActionLineBubblePlacement(cue.bubblePlacement)) {
					errors.push({ path: cuePath + '.bubblePlacement', message: '请把气泡和尾尖移到不同的有效位置，或恢复自动。' });
				}
			} else validateText(cue.description, cuePath + '.description');
		});
		// An invalid next start would falsely invalidate the preceding cue's points.
		if (!('trigger' in entry) || errors.length > beforeCues) return;
		entry.cues.forEach((cue, cueIndex) => {
			const end = petActionCueEndMs(entry.cues, cueIndex, material?.durationMs ?? Infinity);
			const issue = validateCueAlignment(cue, end);
			if (issue) errors.push({ ...issue, path: `${path}.cues.${cueIndex}.${issue.path}` });
		});
	});
	return errors;
}

export function validatePetActionLines(lines: readonly PetActionLine[], materials: readonly TextMaterial[]) {
	return validateEntries(lines, materials, 'lines');
}

export function validatePetActionDescriptions(descriptions: readonly PetActionDescription[], materials: readonly TextMaterial[]) {
	return validateEntries(descriptions, materials, 'descriptions');
}
