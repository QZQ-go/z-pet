import {
	PET_AI_PERSONA_LIMITS,
	sanitizePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type PetTraitsDraftField =
	| "shortDescription"
	| "personality"
	| "relationshipToUser"
	| "tone"
	| "exampleLines"
	| "memorySummary";

export interface PetTraitsDraft {
	name: string;
	avatarSrc: string;
	shortDescription: string;
	/** 整段自由正文；保存时原样写入 `soul.personality`，不按行或分号拆成条目。 */
	personality: string;
	relationshipToUser: string;
	tone: string;
	/** 一行一句；编辑面逐条渲染为行输入，保存时按 `parseExampleLines` 的换行规则还原为 `speechStyle.exampleLines`。 */
	exampleLines: string;
	memorySummary: string;
}

export interface PetTraitsDraftFieldError {
	field: PetTraitsDraftField;
	message: string;
}

export function joinPersonaList(values: string[] | undefined): string {
	return values?.join("\n") ?? "";
}

// 示例台词是整句样本，只在换行处切分：性格正文的 `；` 不再参与任何条目解析。
export function parseExampleLines(value: string): string[] {
	return value
		.split(/\r?\n/u)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
}

export function createPetTraitsDraftFromPersona(
	aiPersona: PetAiPersona,
): PetTraitsDraft {
	return {
		name: aiPersona.identity.name,
		avatarSrc: aiPersona.identity.avatarSrc ?? "",
		shortDescription: aiPersona.identity.shortDescription ?? "",
		personality: aiPersona.soul.personality,
		relationshipToUser: aiPersona.soul.relationshipToUser ?? "",
		tone: aiPersona.speechStyle.tone,
		exampleLines: joinPersonaList(aiPersona.speechStyle.exampleLines),
		memorySummary: "",
	};
}

// 保存只写默认编辑面拥有的字段；调用方未编辑的字段一律来自 previousPersona，
// 不再重建整个 speechStyle，也不再清空无关字段。
export function createPetAiPersonaFromTraitsDraft(
	traitsDraft: PetTraitsDraft,
	previousPersona: PetAiPersona,
): PetAiPersona {
	return sanitizePetAiPersona({
		...previousPersona,
		identity: {
			...previousPersona.identity,
			name: traitsDraft.name,
			avatarSrc: traitsDraft.avatarSrc,
			shortDescription: traitsDraft.shortDescription,
		},
		soul: {
			...previousPersona.soul,
			personality: traitsDraft.personality,
			relationshipToUser: traitsDraft.relationshipToUser,
		},
		speechStyle: {
			...previousPersona.speechStyle,
			tone: traitsDraft.tone,
			exampleLines: parseExampleLines(traitsDraft.exampleLines),
		},
		memorySummary: undefined,
	});
}

// 上限与 sanitize 同源（`PET_AI_PERSONA_LIMITS`）。名称只由输入框的 maxlength 约束：
// 它的产品上限（24）低于存储上限（120），更长的历史值不应把整份草稿判为非法。
export function validatePetTraitsDraft(
	traitsDraft: PetTraitsDraft,
): PetTraitsDraftFieldError[] {
	const errors: PetTraitsDraftFieldError[] = [];

	const pushTextError = (
		field: PetTraitsDraftField,
		label: string,
		value: string,
		limit: number,
	): void => {
		const length = Array.from(value.trim()).length;
		if (length > limit) {
			errors.push({
				field,
				message: `${label}最多 ${limit} 字，当前 ${length} 字。`,
			});
		}
	};

	// 性格按 UTF-16 code unit 计量，与 `sanitizePetAiPersona` 的截断口径一致：
	// 两处用了不同计量时，合法草稿会在保存后被静默切短。其他字段沿用字符（code point）计量。
	const pushPersonalityError = (value: string): void => {
		const limit = PET_AI_PERSONA_LIMITS.personality;
		const length = value.trim().length;
		if (length > limit) {
			errors.push({
				field: "personality",
				message: `性格最多 ${limit} 字，当前 ${length} 字。`,
			});
		}
	};

	pushTextError(
		"shortDescription",
		"身份简介",
		traitsDraft.shortDescription,
		PET_AI_PERSONA_LIMITS.shortDescription,
	);
	pushPersonalityError(traitsDraft.personality);
	pushTextError(
		"relationshipToUser",
		"与用户的关系",
		traitsDraft.relationshipToUser,
		PET_AI_PERSONA_LIMITS.relationshipToUser,
	);
	pushTextError("tone", "语气", traitsDraft.tone, PET_AI_PERSONA_LIMITS.tone);

	const exampleLines = parseExampleLines(traitsDraft.exampleLines);
	if (exampleLines.length > PET_AI_PERSONA_LIMITS.listItems) {
		errors.push({
			field: "exampleLines",
			message: `示例台词最多 ${PET_AI_PERSONA_LIMITS.listItems} 条，当前 ${exampleLines.length} 条。`,
		});
	}

	const longestExampleLineIndex = exampleLines.findIndex(
		(line) => Array.from(line).length > PET_AI_PERSONA_LIMITS.exampleLine,
	);
	if (longestExampleLineIndex >= 0) {
		const length = Array.from(exampleLines[longestExampleLineIndex]).length;
		errors.push({
			field: "exampleLines",
			message: `第 ${longestExampleLineIndex + 1} 条示例台词最多 ${PET_AI_PERSONA_LIMITS.exampleLine} 字，当前 ${length} 字。`,
		});
	}


	return errors;
}

export function resolvePetTraitsDisplayName(
	traitsDraft: PetTraitsDraft,
): string {
	const normalizedName = traitsDraft.name.trim();
	return normalizedName.length > 0 ? normalizedName : "未命名桌宠";
}

export function resolvePetTraitsAvatarSrc(traitsDraft: PetTraitsDraft): string {
	return traitsDraft.avatarSrc.trim();
}

export function resolvePetTraitsDisplayAvatarSrc(
	traitsDraft: PetTraitsDraft,
): string {
	return resolvePetTraitsAvatarSrc(traitsDraft);
}

export type PetTraitsEditableField = PetTraitsDraftField | "name";

const PET_TRAITS_FIELD_PRESENTATION: Record<
	PetTraitsEditableField,
	{ label: string; emptyLabel: string; inputId: string }
> = {
	name: { label: "名称", emptyLabel: "添加名称", inputId: "console-pet-traits-name" },
	shortDescription: {
		label: "身份简介",
		emptyLabel: "添加身份简介",
		inputId: "console-pet-traits-identity",
	},
	personality: {
		label: "性格",
		emptyLabel: "添加性格",
		inputId: "console-pet-traits-personality",
	},
	relationshipToUser: {
		label: "与用户的关系",
		emptyLabel: "添加与用户的关系",
		inputId: "console-pet-traits-relationship",
	},
	tone: { label: "语气", emptyLabel: "添加语气", inputId: "console-pet-traits-tone" },
	exampleLines: {
		label: "示例台词",
		emptyLabel: "添加示例台词",
		inputId: "console-pet-traits-examples",
	},
	memorySummary: {
		label: "记忆 / 偏好",
		emptyLabel: "添加记忆 / 偏好",
		inputId: "console-pet-traits-memory",
	},
};

export function getPetTraitsFieldPresentation(field: PetTraitsEditableField): {
	label: string;
	emptyLabel: string;
	inputId: string;
} {
	return PET_TRAITS_FIELD_PRESENTATION[field];
}

export function formatPetTraitsReadValue(
	value: string,
	emptyLabel = "未填写",
): string {
	const normalizedValue = value.trim();
	return normalizedValue.length > 0 ? normalizedValue : emptyLabel;
}

export function renderPetTraitsHeaderStatus(): string {
	return `
		<div class="pet-console-workspace-actions pet-console-traits-actions" data-traits-actions data-console-workspace-actions>
			<span class="pet-console-traits-save-status" data-traits-save-status role="status" aria-live="polite" aria-atomic="true"></span>
		</div>
	`.trim();
}

function renderTraitsGroup(eyebrow: string, title: string, content: string): string {
	return `
		<section class="pet-console-traits-group">
			<div class="pet-console-traits-group__header">
				<p class="pet-console-traits-group__eyebrow">${eyebrow}</p>
				<h2>${title}</h2>
			</div>
			<div class="pet-console-traits-block">${content}</div>
		</section>
	`.trim();
}

function renderTraitsReadButton(
	field: PetTraitsEditableField,
	value: string,
	options: { strong?: boolean } = {},
): string {
	const presentation = getPetTraitsFieldPresentation(field);
	const isEmpty = value.trim().length === 0;
	const label = `编辑${presentation.label}`;

	return `
		<button
			class="pet-console-traits-field__read"
			type="button"
			data-traits-edit-field="${field}"
			data-traits-field-read="${field}"
			aria-label="${label}"
			aria-controls="${presentation.inputId}"
			aria-expanded="false"
			title="${label}"
		>
			<span
				class="pet-console-traits-read__value${options.strong ? " pet-console-traits-read__value--strong" : ""}${isEmpty ? " pet-console-traits-read__value--empty" : ""}"
				data-traits-read-value="${field}"
			>${escapeHtml(formatPetTraitsReadValue(value, presentation.emptyLabel))}</span>
			<span class="pet-console-traits-field__edit-hint" aria-hidden="true">编辑</span>
		</button>
	`.trim();
}

function renderTraitsFieldRow({
	field,
	value,
	rowClass,
	editor,
	hint,
	strong,
	canEdit = true,
}: {
	field: PetTraitsEditableField;
	value: string;
	rowClass: string;
	editor: string;
	hint?: string;
	strong?: boolean;
	canEdit?: boolean;
}): string {
	const presentation = getPetTraitsFieldPresentation(field);
	if (!canEdit) {
		return `
			<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-read__row ${rowClass}" data-traits-field-row="${field}">
				<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">${presentation.label}</span>
				<span class="pet-console-traits-read__value${strong ? " pet-console-traits-read__value--strong" : ""}" data-traits-read-value="${field}">${escapeHtml(formatPetTraitsReadValue(value))}</span>
			</div>
		`.trim();
	}

	return `
		<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-read__row ${rowClass}" data-traits-field-row="${field}">
			<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
				<label class="${PET_CONSOLE_UI_CLASSES.fieldTitle}" for="${presentation.inputId}">${presentation.label}</label>
				${hint ? `<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">${hint}</span>` : ""}
			</div>
			${renderTraitsReadButton(field, value, { strong })}
			<div class="pet-console-traits-field__editor" data-traits-field-editor="${field}" hidden>${editor}</div>
		</div>
	`.trim();
}

// 属性页只编辑桌宠上下文本身：没有常驻预览舞台，也不承接低频校准入口
// （头身分割线校准在控制台「高级 → 桌宠交互」）。
export function renderPetTraitsPanel({
	traitsDraft,
	canEdit = true,
}: {
	traitsDraft: PetTraitsDraft;
	canEdit?: boolean;
}): string {
	const displayAvatarSrc = resolvePetTraitsDisplayAvatarSrc(traitsDraft);
	const hasDisplayAvatarSrc = displayAvatarSrc.length > 0;
	const escapedDisplayAvatarSrc = escapeHtml(displayAvatarSrc);
	const displayName = escapeHtml(resolvePetTraitsDisplayName(traitsDraft));
	const avatarAlt = `${displayName}头像`;
	const avatarActionLabel = hasDisplayAvatarSrc ? "编辑头像" : "添加头像";
	const avatarPreview = `
		<img
			class="pet-console-traits-avatar-editor__preview"
			data-traits-avatar-preview
			${hasDisplayAvatarSrc ? `src="${escapedDisplayAvatarSrc}"` : ""}
			alt="${avatarAlt}"
			draggable="false"
			${hasDisplayAvatarSrc ? "" : "hidden"}
		/>
		<span class="pet-console-traits-avatar-editor__blank" data-traits-avatar-preview-blank${hasDisplayAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
	`.trim();
	const identityFields = `
		<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-read__row pet-console-traits-read__row--avatar pet-console-traits-avatar-field">
			<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
				<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">头像</span>
			</div>
			<div class="pet-console-traits-avatar-editor">
				${canEdit ? `<button
					class="pet-console-traits-avatar-editor__preview-frame"
					type="button"
					data-traits-avatar-edit
					aria-label="${avatarActionLabel}"
					title="${avatarActionLabel}"
				>
					${avatarPreview}
					<span class="pet-console-traits-avatar-editor__edit-hint" data-traits-avatar-edit-hint aria-hidden="true">${hasDisplayAvatarSrc ? "编辑" : "添加"}</span>
				</button>
				<p class="pet-console-traits-avatar-editor__status" data-traits-avatar-status aria-live="polite"></p>` : avatarPreview}
			</div>
		</div>
		${renderTraitsFieldRow({
			canEdit,
			field: "name",
			value: traitsDraft.name,
			rowClass: "pet-console-traits-read__row--name pet-console-traits-name-field",
			strong: true,
			editor: `<input
				id="console-pet-traits-name"
				class="${PET_CONSOLE_UI_CLASSES.textInput} pet-console-traits-name-input"
				data-traits-setting="name"
				type="text"
				maxlength="${PET_AI_PERSONA_LIMITS.nameInput}"
				placeholder="给这只桌宠起个名字"
				value="${escapeHtml(traitsDraft.name)}"
				disabled
			/>`,
		})}
		${renderTraitsFieldRow({
			canEdit,
			field: "shortDescription",
			value: traitsDraft.shortDescription,
			rowClass: "pet-console-traits-read__row--block pet-console-traits-read__row--identity pet-console-field--textarea",
			editor: `<textarea id="console-pet-traits-identity" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet" data-traits-setting="shortDescription" rows="2" placeholder="它是谁？例如：住在桌角的小旅行家，对陌生事物很好奇。" disabled>${escapeHtml(traitsDraft.shortDescription)}</textarea>${renderTraitsFieldError("shortDescription")}`,
		})}
	`;
	const personaFields = `
		${renderTraitsFieldRow({
			canEdit,
			field: "personality",
			value: traitsDraft.personality,
			rowClass: "pet-console-traits-read__row--block pet-console-traits-read__row--soul pet-console-field--textarea",
			hint: `可以写一段，也可以分几段；换行和分号都算正文，最多 ${PET_AI_PERSONA_LIMITS.personality} 字。`,
			editor: `<textarea id="console-pet-traits-personality" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet" data-traits-setting="personality" rows="4" placeholder="它是什么性格、通常怎么反应？例如：有点嘴硬，被夸会高兴，但装作不在意。你忙时会安静陪着。" disabled>${escapeHtml(traitsDraft.personality)}</textarea>${renderTraitsFieldError("personality")}`,
		})}
		${renderTraitsFieldRow({
			canEdit,
			field: "relationshipToUser",
			value: traitsDraft.relationshipToUser,
			rowClass: "pet-console-traits-read__row--block pet-console-field--textarea",
			hint: "描述角色关系，不用编造真实共同经历。",
			editor: `<textarea id="console-pet-traits-relationship" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet" data-traits-setting="relationshipToUser" rows="2" placeholder="它和你怎样相处？例如：把你当旅伴，熟悉但不过度亲昵。" disabled>${escapeHtml(traitsDraft.relationshipToUser)}</textarea>${renderTraitsFieldError("relationshipToUser")}`,
		})}
	`;
	const speechFields = `
		${renderTraitsFieldRow({
			canEdit,
			field: "tone",
			value: traitsDraft.tone,
			rowClass: "pet-console-traits-read__row--block pet-console-field--textarea",
			hint: "口头禅也可以写在这里，例如「交给我吧」。",
			editor: `<textarea id="console-pet-traits-tone" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet" data-traits-setting="tone" rows="2" placeholder="它怎么说话？例如：说话直爽，偶尔打趣；认真时会讲清楚。" disabled>${escapeHtml(traitsDraft.tone)}</textarea>${renderTraitsFieldError("tone")}`,
		})}
		${canEdit ? renderTraitsExampleLinesRow(traitsDraft) : renderTraitsFieldRow({
			field: "exampleLines",
			value: parseExampleLines(traitsDraft.exampleLines).join("\n"),
			rowClass: "pet-console-traits-read__row--block",
			canEdit,
			editor: "",
		})}
	`;
	const memoryFields = renderTraitsFieldRow({
		field: "memorySummary",
		value: "",
		rowClass: "pet-console-traits-read__row--block pet-console-traits-read__row--memory pet-console-field--textarea",
		hint: "只属于这只桌宠，不随套组分享。清空不会删除聊天记录、撤销副本或已有备份。",
		editor: `<textarea id="console-pet-traits-memory" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet" data-traits-setting="memorySummary" rows="3" placeholder="记录称呼、长期约定或偏好的互动方式。" disabled></textarea>${renderTraitsFieldError("memorySummary")}<div class="pet-console-memory-actions"><span data-memory-status role="status">读取中…</span><button type="button" class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" data-memory-clear disabled>清空</button><button type="button" class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" data-memory-undo disabled>撤销最近修改</button><button type="button" class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" data-memory-latest hidden>查看最新内容</button></div><div data-memory-conflict hidden><pre data-memory-latest-content></pre><button type="button" class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact}" data-memory-use-latest>采用最新内容</button></div>`,
	});

	return `
		<section class="pet-console-panel pet-console-traits-panel" data-console-panel="traits">
			<div class="pet-console-traits-inspector" data-traits-inspector>
				<div class="pet-console-traits-fields pet-console-traits-form" data-traits-fields data-traits-form aria-label="桌宠属性表单">
					${renderTraitsGroup("Identity", "基本资料", identityFields)}
					${renderTraitsGroup("Persona", "性格与相处", personaFields)}
					${renderTraitsGroup("Speech", "说话方式", speechFields)}
					${renderTraitsGroup("Memory", "记忆 / 偏好", memoryFields)}
				</div>
			</div>
		</section>
	`.trim();
}

export const PET_TRAITS_EXAMPLE_ROWS_ID = "console-pet-traits-examples";
export const PET_TRAITS_EXAMPLE_TITLE_ID = "console-pet-traits-examples-title";

// ZP-2026-0157：示例台词不再折叠。读态的每条台词本身就是编辑入口，
// 折叠只会让它变成需要额外一次展开的次级内容，并且遮挡条数与写法示范。
function renderTraitsExampleLinesRow(traitsDraft: PetTraitsDraft): string {
	return `
		<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-read__row" data-traits-field-row="exampleLines" role="group" aria-labelledby="${PET_TRAITS_EXAMPLE_TITLE_ID}">
			<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
				<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}" id="${PET_TRAITS_EXAMPLE_TITLE_ID}">示例台词</span>
			</div>
			<div class="pet-console-traits-examples__read" data-traits-field-read="exampleLines" data-traits-example-lines>
				${renderTraitsExampleLinesBody(traitsDraft)}
			</div>
			<div class="pet-console-traits-field__editor pet-console-traits-examples__editor" data-traits-field-editor="exampleLines" hidden>
				${renderTraitsExampleLinesEditor(traitsDraft)}
			</div>
		</div>
	`.trim();
}

function renderTraitsExampleLinesEditor(traitsDraft: PetTraitsDraft): string {
	const exampleLines = parseExampleLines(traitsDraft.exampleLines);
	const rows = exampleLines.length > 0 ? exampleLines : [""];

	return `
		<div class="pet-console-traits-examples__rows" id="${PET_TRAITS_EXAMPLE_ROWS_ID}" data-traits-example-rows>
			${rows.map((line, index) => renderTraitsExampleLineRow(line, index)).join("")}
		</div>
		<div class="pet-console-traits-examples__footer">
			<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact} pet-console-traits-examples__add" type="button" data-traits-example-add disabled>添加一条</button>
			<span class="pet-console-traits-examples__count" data-traits-example-count>${rows.length} / ${PET_AI_PERSONA_LIMITS.listItems}</span>
		</div>
		${renderTraitsFieldError("exampleLines")}
		<p class="pet-console-traits-examples__hint">整句示范它平时的说法，不是每轮都要念的口头禅。最多 ${PET_AI_PERSONA_LIMITS.listItems} 条，每条 ${PET_AI_PERSONA_LIMITS.exampleLine} 字，可以都不填。</p>
	`.trim();
}

// 编辑面一行一条：Enter 新建、空行 Backspace 删行都由 traits-panel 的行容器委托处理。
export function renderTraitsExampleLineRow(line: string, index: number): string {
	return `
		<div class="pet-console-traits-examples__row" data-traits-example-row>
			<input
				class="${PET_CONSOLE_UI_CLASSES.textInput} pet-console-traits-examples__input"
				data-traits-setting="exampleLines"
				data-traits-example-line-index="${index}"
				type="text"
				aria-label="第 ${index + 1} 条示例台词"
				placeholder="写一句它平时会怎么说。"
				value="${escapeHtml(line)}"
				disabled
			/>
			<button class="pet-console-traits-examples__remove" type="button" data-traits-example-remove aria-label="删除第 ${index + 1} 条示例台词" disabled>×</button>
		</div>
	`.trim();
}

export function renderTraitsExampleLinesBody(traitsDraft: PetTraitsDraft): string {
	const exampleLines = parseExampleLines(traitsDraft.exampleLines);
	if (exampleLines.length === 0) {
		return `
			<p class="pet-console-traits-examples__empty">还没有示例台词。</p>
			<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostCompact} pet-console-traits-examples__add-empty" type="button" data-traits-edit-field="exampleLines" aria-controls="${PET_TRAITS_EXAMPLE_ROWS_ID}" aria-expanded="false">添加示例台词</button>
		`.trim();
	}

	return `
		<ul class="pet-console-traits-examples__list">
			${exampleLines
				.map(
					(line, index) => `
						<li class="pet-console-traits-examples__item">
							<button class="pet-console-traits-examples__line" type="button" data-traits-edit-field="exampleLines" data-traits-example-line-index="${index}" aria-controls="${PET_TRAITS_EXAMPLE_ROWS_ID}" aria-expanded="false" title="编辑这条示例台词">
								<span class="pet-console-traits-examples__text">${escapeHtml(line)}</span>
							</button>
						</li>
					`.trim(),
				)
				.join("")}
		</ul>
	`.trim();
}

function renderTraitsFieldError(field: PetTraitsDraftField): string {
	return `<span class="${PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger} pet-console-traits-field-error" data-traits-field-error="${field}" role="status" hidden></span>`;
}
