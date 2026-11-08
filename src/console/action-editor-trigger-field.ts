import type { PetActionEditorActionGroup } from "../suite/pet-action-editor-model";
import {
  PET_TRIGGER_SEMANTICS,
  type PetTriggerBindings,
  type PetTriggerSourceKey,
  type PetTriggerToken,
  SCHEDULER_FREE_ACTIVITY_POOL_BINDING_ID,
} from "../state/pet-preferences";
import { escapeHtml } from "./rendering";
import { PET_CONSOLE_UI_CLASSES } from "./ui-classes";
import { renderActionEditorSelectField } from "./action-editor-select-field";

type ActionEditorTriggerSource = "none" | PetTriggerSourceKey;

export const ACTION_EDITOR_RUNTIME_TRIGGER_TOKENS = PET_TRIGGER_SEMANTICS.map(
  ({ token, label, hint }) => ({
    token,
    label,
    hint,
  }),
) satisfies ReadonlyArray<{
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
  PetTriggerSourceKey
> = PET_TRIGGER_SEMANTICS.reduce(
  (sources, semantic) => {
    sources[semantic.token] = semantic.sourceKey;
    return sources;
  },
  {} as Record<PetTriggerToken, PetTriggerSourceKey>,
);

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

  const currentToken = token ?? tokenOptions[0].token;

  return renderActionEditorSelectField({
    selectAttributes: `data-action-editor-trigger-target="${actionGroupId}"`,
    selectClassName: "pet-action-editor-action-card__select pet-action-editor-action-card__trigger-target",
    nativeOptions: tokenOptions
      .map(
        (option) =>
          `<option value="${escapeHtml(option.token)}"${option.token === token ? " selected" : ""}>${escapeHtml(option.label)}</option>`,
      )
      .join(""),
    menuOptions: tokenOptions.map((option) => ({
      value: option.token,
      label: option.label,
    })),
    currentValue: currentToken,
    ariaLabel: "触发目标",
    menuAttribute: `data-action-editor-trigger-target-menu="${actionGroupId}"`,
    menuClassName: "pet-action-editor-select-menu",
  });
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
			${renderActionEditorSelectField({
        selectAttributes: `data-action-editor-trigger-source="${actionGroupId}"`,
        selectClassName: "pet-action-editor-action-card__select pet-action-editor-action-card__trigger-source",
        nativeOptions: sourceOptions
          .map(
            (option) =>
              `<option value="${option.source}"${option.source === source ? " selected" : ""}>${option.label}</option>`,
          )
          .join(""),
        menuOptions: sourceOptions.map((option) => ({
          value: option.source,
          label: option.label,
        })),
        currentValue: source,
        ariaLabel: "触发方式",
        menuAttribute: `data-action-editor-trigger-source-menu="${actionGroupId}"`,
        menuClassName: "pet-action-editor-select-menu",
      })}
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
