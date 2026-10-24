import {
	PET_AI_PERSONA_LIMITS,
	sanitizePetAiPersona,
	type PetAiPersona,
} from "../ai/pet-ai-persona";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

export type PetTraitsDraftField =
	| "shortDescription"
	| "coreTraits"
	| "relationshipToUser"
	| "tone"
	| "exampleLines"
	| "memorySummary";

export interface PetTraitsDraft {
	name: string;
	avatarSrc: string;
	shortDescription: string;
	/** 一行一条；保存时按 `parsePersonaList` 的切分规则还原为 `soul.coreTraits`。 */
	coreTraits: string;
	relationshipToUser: string;
	tone: string;
	/** 一行一句；保存时按 `parseExampleLines` 的换行规则还原为 `speechStyle.exampleLines`。 */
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

export function parsePersonaList(value: string): string[] {
	return value
		.split(/\n|；|;/u)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
}

// 示例台词是整句样本，只在换行处切分：人设列表的 `；` 规则会把句内分号切开。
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
		coreTraits: joinPersonaList(aiPersona.soul.coreTraits),
		relationshipToUser: aiPersona.soul.relationshipToUser ?? "",
		tone: aiPersona.speechStyle.tone,
		exampleLines: joinPersonaList(aiPersona.speechStyle.exampleLines),
		memorySummary: aiPersona.memorySummary ?? "",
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
			coreTraits: parsePersonaList(traitsDraft.coreTraits),
			relationshipToUser: traitsDraft.relationshipToUser,
		},
		speechStyle: {
			...previousPersona.speechStyle,
			tone: traitsDraft.tone,
			exampleLines: parseExampleLines(traitsDraft.exampleLines),
		},
		memorySummary: traitsDraft.memorySummary,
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

	const pushListErrors = (
		field: PetTraitsDraftField,
		label: string,
		value: string,
	): void => {
		const items = parsePersonaList(value);
		if (items.length > PET_AI_PERSONA_LIMITS.listItems) {
			errors.push({
				field,
				message: `${label}最多 ${PET_AI_PERSONA_LIMITS.listItems} 条，当前 ${items.length} 条。`,
			});
		}

		const longest = items.reduce((max, item) => Math.max(max, Array.from(item).length), 0);
		if (longest > PET_AI_PERSONA_LIMITS.listItem) {
			errors.push({
				field,
				message: `${label}每条最多 ${PET_AI_PERSONA_LIMITS.listItem} 字，当前最长 ${longest} 字。`,
			});
		}
	};

	pushTextError(
		"shortDescription",
		"身份简介",
		traitsDraft.shortDescription,
		PET_AI_PERSONA_LIMITS.shortDescription,
	);
	pushListErrors("coreTraits", "性格", traitsDraft.coreTraits);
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

	const longestExampleLine = exampleLines.reduce(
		(max, line) => Math.max(max, Array.from(line).length),
		0,
	);
	if (longestExampleLine > PET_AI_PERSONA_LIMITS.exampleLine) {
		errors.push({
			field: "exampleLines",
			message: `示例台词每条最多 ${PET_AI_PERSONA_LIMITS.exampleLine} 字，当前最长 ${longestExampleLine} 字。`,
		});
	}

	pushTextError(
		"memorySummary",
		"记忆 / 偏好",
		traitsDraft.memorySummary,
		PET_AI_PERSONA_LIMITS.memorySummary,
	);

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

function resolvePetTraitsDetailValue(value: string): string {
	const normalizedValue = value.trim();
	return normalizedValue.length > 0 ? normalizedValue : "未填写";
}

export function formatPetTraitsReadValue(value: string): string {
	return resolvePetTraitsDetailValue(value);
}

export function renderPetTraitsHeaderActions(): string {
	return `
		<div class="pet-console-workspace-actions pet-console-traits-actions" data-traits-actions data-console-workspace-actions>
			<div class="pet-console-traits-actions__controls">
				<button class="${PET_CONSOLE_UI_CLASSES.buttonGhostHeaderPill} pet-console-workspace-actions__button" type="button" data-traits-mode-action="edit">编辑</button>
			</div>
		</div>
	`.trim();
}

// 属性页只编辑桌宠上下文本身：没有常驻预览舞台，也不承接低频校准入口
// （头身分割线校准在控制台「高级 → 桌宠交互」）。
export function renderPetTraitsPanel({
	traitsDraft,
}: {
	traitsDraft: PetTraitsDraft;
}): string {
	const escapedName = escapeHtml(traitsDraft.name);
	const displayAvatarSrc = resolvePetTraitsDisplayAvatarSrc(traitsDraft);
	const hasDisplayAvatarSrc = displayAvatarSrc.length > 0;
	const escapedDisplayAvatarSrc = escapeHtml(displayAvatarSrc);
	const displayName = escapeHtml(resolvePetTraitsDisplayName(traitsDraft));
	const avatarAlt = `${displayName}头像`;

	return `
		<section class="pet-console-panel pet-console-traits-panel" data-console-panel="traits">
			<div class="pet-console-traits-inspector" data-traits-inspector data-traits-mode="read">
					<div class="pet-console-traits-fields" data-traits-fields>
						<div class="pet-console-traits-read" data-traits-read>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Identity</p>
									<h2>基本资料</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--avatar">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">头像</span>
										</div>
										<div class="pet-console-traits-read__value pet-console-traits-avatar-value">
											<div class="pet-console-traits-inspector__avatar">
												<img data-traits-read-avatar${hasDisplayAvatarSrc ? ` src="${escapedDisplayAvatarSrc}"` : ""} alt="${avatarAlt}" draggable="false"${hasDisplayAvatarSrc ? "" : " hidden"} />
												<span class="pet-console-traits-inspector__avatar-blank" data-traits-read-avatar-blank${hasDisplayAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
											</div>
										</div>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--name">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">名称</span>
										</div>
										<p class="pet-console-traits-read__value pet-console-traits-read__value--strong" data-traits-read-value="name">${displayName}</p>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--identity">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">身份简介</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="shortDescription">${escapeHtml(formatPetTraitsReadValue(traitsDraft.shortDescription))}</p>
									</div>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Persona</p>
									<h2>性格与相处</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--soul">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">性格</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="coreTraits">${escapeHtml(formatPetTraitsReadValue(traitsDraft.coreTraits))}</p>
									</div>
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--relationship">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">与用户的关系</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="relationshipToUser">${escapeHtml(formatPetTraitsReadValue(traitsDraft.relationshipToUser))}</p>
									</div>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Speech</p>
									<h2>说话方式</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--tone">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">语气</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="tone">${escapeHtml(formatPetTraitsReadValue(traitsDraft.tone))}</p>
									</div>
									${renderTraitsExampleLinesDisclosure(traitsDraft, { editable: false })}
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Memory</p>
									<h2>记忆 / 偏好</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="pet-console-traits-read__row pet-console-traits-read__row--block pet-console-traits-read__row--memory">
										<div class="pet-console-traits-read__copy">
											<span class="pet-console-traits-read__label">记忆 / 偏好</span>
										</div>
										<p class="pet-console-traits-read__value" data-traits-read-value="memorySummary">${escapeHtml(formatPetTraitsReadValue(traitsDraft.memorySummary))}</p>
									</div>
								</div>
							</section>
						</div>
						<div class="pet-console-traits-form" data-traits-form aria-label="桌宠属性表单">
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Identity</p>
									<h2>基本资料</h2>
								</div>
								<div class="pet-console-traits-block">
									<div class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-avatar-field">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">头像</span>
										</div>
										<div class="pet-console-traits-avatar-editor">
											<div class="pet-console-traits-avatar-editor__preview-frame">
												<img
													class="pet-console-traits-avatar-editor__preview"
													data-traits-avatar-preview
													${hasDisplayAvatarSrc ? `src="${escapedDisplayAvatarSrc}"` : ""}
													alt="${avatarAlt}"
													draggable="false"
													${hasDisplayAvatarSrc ? "" : "hidden"}
												/>
												<span class="pet-console-traits-avatar-editor__blank" data-traits-avatar-preview-blank${hasDisplayAvatarSrc ? " hidden" : ""} aria-hidden="true"></span>
											</div>
											<div class="pet-console-traits-avatar-editor__controls" data-traits-avatar-controls>
												<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-traits-avatar-reset>清除头像</button>
												<button class="${PET_CONSOLE_UI_CLASSES.buttonGhost}" type="button" data-traits-avatar-edit>编辑头像</button>
												<p class="pet-console-traits-avatar-editor__status" data-traits-avatar-status aria-live="polite"></p>
											</div>
										</div>
									</div>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-traits-name-field" for="console-pet-traits-name">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">名称</span>
										</div>
										<input
											id="console-pet-traits-name"
											class="${PET_CONSOLE_UI_CLASSES.textInput} pet-console-traits-name-input"
											data-traits-setting="name"
											type="text"
											maxlength="${PET_AI_PERSONA_LIMITS.nameInput}"
											placeholder="给这只桌宠起个名字"
											value="${escapedName}"
										/>
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--identity" for="console-pet-traits-identity">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">身份简介</span>
										</div>
										<textarea id="console-pet-traits-identity" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="shortDescription" rows="2" placeholder="一句话说明它是谁。">${escapeHtml(traitsDraft.shortDescription)}</textarea>
										${renderTraitsFieldError("shortDescription")}
									</label>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Persona</p>
									<h2>性格与相处</h2>
								</div>
								<div class="pet-console-traits-block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--soul" for="console-pet-traits-soul">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">性格</span>
											<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">一行一条，最多 ${PET_AI_PERSONA_LIMITS.listItems} 条、每条 ${PET_AI_PERSONA_LIMITS.listItem} 字。</span>
										</div>
										<textarea id="console-pet-traits-soul" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--large" data-traits-setting="coreTraits" rows="4" placeholder="每行写一条稳定、看得见的性格或默认行为。">${escapeHtml(traitsDraft.coreTraits)}</textarea>
										${renderTraitsFieldError("coreTraits")}
									</label>
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--relationship" for="console-pet-traits-relationship">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">与用户的关系</span>
										</div>
										<textarea id="console-pet-traits-relationship" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="relationshipToUser" rows="2" placeholder="它把这台电脑的主人当成谁。">${escapeHtml(traitsDraft.relationshipToUser)}</textarea>
										${renderTraitsFieldError("relationshipToUser")}
									</label>
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Speech</p>
									<h2>说话方式</h2>
								</div>
								<div class="pet-console-traits-block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--tone" for="console-pet-traits-tone">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">语气</span>
											<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">口头禅也可以写在这里，例如「交给我吧」。</span>
										</div>
										<textarea id="console-pet-traits-tone" class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact" data-traits-setting="tone" rows="2" placeholder="例如：轻快、简短、偶尔吐槽。">${escapeHtml(traitsDraft.tone)}</textarea>
										${renderTraitsFieldError("tone")}
									</label>
									${renderTraitsExampleLinesDisclosure(traitsDraft, { editable: true })}
								</div>
							</section>
							<section class="pet-console-traits-group">
								<div class="pet-console-traits-group__header">
									<p class="pet-console-traits-group__eyebrow">Memory</p>
									<h2>记忆 / 偏好</h2>
								</div>
								<div class="pet-console-traits-block">
									<label class="${PET_CONSOLE_UI_CLASSES.field} pet-console-field--inline pet-console-field--textarea pet-console-traits-field--memory" for="console-pet-traits-memory">
										<div class="${PET_CONSOLE_UI_CLASSES.fieldCopy}">
											<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">记忆 / 偏好</span>
										</div>
										<textarea
											id="console-pet-traits-memory"
											class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-textarea--compact"
											data-traits-setting="memorySummary"
											rows="3"
											placeholder="记录称呼、长期约定或偏好的互动方式。"
										>${escapeHtml(traitsDraft.memorySummary)}</textarea>
										${renderTraitsFieldError("memorySummary")}
									</label>
								</div>
							</section>
						</div>
					</div>
				</div>
		</section>
	`.trim();
}

// 读态展示逐条列表，编辑态给出多行输入；两种情况共用同一个折叠容器。
function renderTraitsExampleLinesDisclosure(
	traitsDraft: PetTraitsDraft,
	options: { editable: boolean },
): string {
	const exampleLines = parseExampleLines(traitsDraft.exampleLines);
	const readMeta = `${exampleLines.length > 0 ? `${exampleLines.length} 条` : "无"} · 可编辑`;
	const editMeta = `一行一句 · 最多 ${PET_AI_PERSONA_LIMITS.listItems} 条`;
	const metaAttribute = options.editable ? "" : " data-traits-example-lines-meta";
	const bodyAttribute = options.editable ? "" : " data-traits-example-lines";

	return `
		<details class="pet-ui-disclosure pet-console-traits-examples">
			<summary class="pet-ui-disclosure__summary">
				<span class="pet-console-traits-examples__title">示例台词</span>
				<span class="pet-console-traits-examples__meta"${metaAttribute}>${options.editable ? editMeta : readMeta}</span>
			</summary>
			<div class="pet-ui-disclosure__body pet-console-traits-examples__body"${bodyAttribute}>
				${options.editable ? renderTraitsExampleLinesEditor(traitsDraft) : renderTraitsExampleLinesBody(traitsDraft)}
			</div>
		</details>
	`.trim();
}

// 示例台词是整句样本，一行一条直接编辑；条数与单条上限在保存时校验。
function renderTraitsExampleLinesEditor(traitsDraft: PetTraitsDraft): string {
	return `
		<textarea
			id="console-pet-traits-examples"
			class="${PET_CONSOLE_UI_CLASSES.textarea} pet-ui-textarea--quiet pet-console-traits-examples__textarea"
			data-traits-setting="exampleLines"
			rows="6"
			aria-label="示例台词"
			placeholder="一行一句，写它平时会怎么说。"
		>${escapeHtml(traitsDraft.exampleLines)}</textarea>
		${renderTraitsFieldError("exampleLines")}
		<p class="pet-console-traits-examples__hint">整句示范它平时的说法，不是每轮都要念的口头禅。最多 ${PET_AI_PERSONA_LIMITS.listItems} 条，每条 ${PET_AI_PERSONA_LIMITS.exampleLine} 字。</p>
	`.trim();
}

export function renderTraitsExampleLinesBody(traitsDraft: PetTraitsDraft): string {
	const exampleLines = parseExampleLines(traitsDraft.exampleLines);

	if (exampleLines.length === 0) {
		return '<p class="pet-console-traits-examples__empty">还没有示例台词。点「编辑」可以写几句它平时会说的话。</p>';
	}

	return `<ul class="pet-console-traits-examples__list">${exampleLines
		.map((line) => `<li>${escapeHtml(line)}</li>`)
		.join("")}</ul>`;
}

function renderTraitsFieldError(field: PetTraitsDraftField): string {
	return `<span class="${PET_CONSOLE_UI_CLASSES.fieldFeedbackDanger} pet-console-traits-field-error" data-traits-field-error="${field}" role="status" hidden></span>`;
}
