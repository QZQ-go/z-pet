import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import {
  type PetTriggerBindings,
  type PetTriggerToken,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-preferences";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";

type ActionEditorTriggerSource = "none" | "scheduler" | "user" | "ai";

export const ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS = [
  {
    token: "pet-click.head",
    label: "点击头部",
    hint: "保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。",
  },
  {
    token: "pet-click.body",
    label: "点击身体",
    hint: "保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。",
  },
  {
    token: "context-menu.feedback",
    label: "右键菜单反馈",
    hint: "保存到当前桌宠套组；指向已删除动作组时会自动变成无响应。",
  },
  {
    token: "scheduler.free-activity",
    label: "空闲自由活动",
    hint: "选择一个自由活动动作组作为空闲自动触发目标；无响应表示跳过自由活动。",
  },
  {
    token: "ai.action.expression",
    label: "星星眼时播放",
    hint: "AI 请求星星眼表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-singing",
    label: "唱歌时播放",
    hint: "AI 请求唱歌表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-crying",
    label: "大哭时播放",
    hint: "AI 请求大哭表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-angry",
    label: "生气时播放",
    hint: "AI 请求生气表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-happy",
    label: "开心表情时播放",
    hint: "AI 请求开心表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-sleepy",
    label: "困倦时播放",
    hint: "AI 请求困倦表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-smug",
    label: "得意时播放",
    hint: "AI 请求得意表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.action.expression-confused",
    label: "疑惑时播放",
    hint: "AI 请求疑惑表情时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.expression.happy",
    label: "开心时播放",
    hint: "AI 触发开心情绪时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.expression.shy",
    label: "害羞时播放",
    hint: "AI 触发害羞情绪时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.presence.thinking",
    label: "思考时播放",
    hint: "聊天等待模型回复时优先播放这里绑定的动作组。",
  },
  {
    token: "ai.presence.working",
    label: "工作时播放",
    hint: "聊天执行外部工作时优先播放这里绑定的动作组。",
  },
] as const satisfies ReadonlyArray<{
  token: PetTriggerToken;
  label: string;
  hint: string;
}>;

const ACTION_EDITOR_TRIGGER_SOURCE_OPTIONS = [
  { source: "none", label: "无触发" },
  { source: "scheduler", label: "空闲自动" },
  { source: "user", label: "用户操作" },
  { source: "ai", label: "AI 情绪入口" },
] as const satisfies ReadonlyArray<{
  source: ActionEditorTriggerSource;
  label: string;
}>;

const ACTION_EDITOR_TRIGGER_TOKEN_SOURCES: Record<
  PetTriggerToken,
  Exclude<ActionEditorTriggerSource, "none">
> = {
  "pet-click.head": "user",
  "pet-click.body": "user",
  "context-menu.feedback": "user",
  "scheduler.free-activity": "scheduler",
  "ai.action.expression": "ai",
  "ai.action.expression-singing": "ai",
  "ai.action.expression-crying": "ai",
  "ai.action.expression-angry": "ai",
  "ai.action.expression-happy": "ai",
  "ai.action.expression-sleepy": "ai",
  "ai.action.expression-smug": "ai",
  "ai.action.expression-confused": "ai",
  "ai.expression.happy": "ai",
  "ai.expression.shy": "ai",
  "ai.presence.thinking": "ai",
  "ai.presence.working": "ai",
};

function resolveActionEditorTriggerOptionsForSource(
  source: ActionEditorTriggerSource,
): Array<(typeof ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS)[number]> {
  if (source === "none") {
    return [];
  }

  return ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS.filter(
    (option) => ACTION_EDITOR_TRIGGER_TOKEN_SOURCES[option.token] === source,
  );
}

export function isActionEditorActionGroupMatchedByTrigger({
  actionGroup,
  token,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  token: PetTriggerToken;
  triggerBindings: PetTriggerBindings;
}): boolean {
  const binding = triggerBindings[token];

  if (
    token === "scheduler.free-activity" &&
    binding === SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID
  ) {
    return actionGroup.summary.stateGroupId === "free-activity";
  }

  return binding === actionGroup.id;
}

function resolveActionEditorTriggerSourceOptions({
  actionGroup,
}: {
  actionGroup: PetActionEditorActionGroup;
}): Array<(typeof ACTION_EDITOR_TRIGGER_SOURCE_OPTIONS)[number]> {
  if (!(actionGroup.authoringPolicy?.canBindToTriggers ?? true)) {
    return [];
  }

  return ACTION_EDITOR_TRIGGER_SOURCE_OPTIONS.filter(
    (option) =>
      option.source !== "scheduler" ||
      actionGroup.summary.stateGroupId === "free-activity",
  );
}

function renderActionEditorTriggerTargetControl({
  actionGroupId,
  source,
  token,
}: {
  actionGroupId: string;
  source: ActionEditorTriggerSource;
  token: PetTriggerToken | null;
}): string {
  if (source === "scheduler") {
    return `
			<div class="pet-action-editor-action-card__trigger-fixed-target" data-action-editor-trigger-fixed-target="${actionGroupId}">
				随机自由活动
			</div>
		`.trim();
  }

  const tokenOptions = resolveActionEditorTriggerOptionsForSource(source);

  if (tokenOptions.length === 0) {
    return "";
  }

  return `
		<select class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-action-editor-action-card__trigger-target" data-action-editor-trigger-target="${actionGroupId}">
			${tokenOptions
        .map(
          (option) =>
            `<option value="${option.token}"${option.token === token ? " selected" : ""}>${option.label}</option>`,
        )
        .join("")}
		</select>
	`.trim();
}

function renderActionEditorTriggerRuleRow({
  actionGroup,
  token,
}: {
  actionGroup: PetActionEditorActionGroup;
  token: PetTriggerToken | null;
}): string {
  const actionGroupId = escapeHtml(actionGroup.id);
  const source: ActionEditorTriggerSource = token
    ? ACTION_EDITOR_TRIGGER_TOKEN_SOURCES[token]
    : "none";
  const sourceOptions = resolveActionEditorTriggerSourceOptions({
    actionGroup,
  });

  return `
		<div class="pet-action-editor-action-card__trigger-rule" data-action-editor-trigger-rule="${actionGroupId}" data-action-editor-trigger-current-token="${token ?? ""}">
			<select class="${PET_CONSOLE_UI_CLASSES.select} pet-action-editor-action-card__select pet-action-editor-action-card__trigger-source" data-action-editor-trigger-source="${actionGroupId}">
				${sourceOptions
          .map(
            (option) =>
              `<option value="${option.source}"${option.source === source ? " selected" : ""}>${option.label}</option>`,
          )
          .join("")}
			</select>
			${renderActionEditorTriggerTargetControl({
        actionGroupId,
        source,
        token,
      })}
		</div>
	`.trim();
}

function resolveActionEditorPrimaryTriggerToken({
  actionGroup,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  triggerBindings: PetTriggerBindings;
}): PetTriggerToken | null {
  return (
    ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS.find(({ token }) =>
      isActionEditorActionGroupMatchedByTrigger({
        actionGroup,
        token,
        triggerBindings,
      }),
    )?.token ?? null
  );
}

export function renderActionEditorTriggerField({
  actionGroup,
  triggerBindings,
}: {
  actionGroup: PetActionEditorActionGroup;
  triggerBindings: PetTriggerBindings;
}): string {
  const sourceOptions = resolveActionEditorTriggerSourceOptions({
    actionGroup,
  });

  if (sourceOptions.length === 0) {
    return `
			<label class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-action-card__trigger-field">
				<div class="${PET_CONSOLE_UI_CLASSES.fieldHeader}">
					<span class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">触发方式</span>
				</div>
				<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">这个动作组暂不支持触发绑定。</span>
			</label>
		`.trim();
  }

  const primaryToken = resolveActionEditorPrimaryTriggerToken({
    actionGroup,
    triggerBindings,
  });

  return `
		<fieldset class="${PET_CONSOLE_UI_CLASSES.field} pet-action-editor-action-card__trigger-field">
			<legend class="${PET_CONSOLE_UI_CLASSES.fieldTitle}">触发方式</legend>
			<div class="pet-action-editor-action-card__trigger-rules" data-action-editor-trigger-rules="${escapeHtml(actionGroup.id)}">
				${renderActionEditorTriggerRuleRow({
          actionGroup,
          token: primaryToken,
        })}
			</div>
			<span class="${PET_CONSOLE_UI_CLASSES.fieldHint}">每个动作组当前只绑定一种触发；需要多入口时可复制动作组再分别绑定。</span>
		</fieldset>
	`.trim();
}
