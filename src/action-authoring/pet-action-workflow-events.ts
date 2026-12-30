/**
 * ZP-2026-0160：action workflow 自定义事件名 contract。
 *
 * 事件名被测试 helper 与控制台测试直接引用；放在独立轻量模块，避免为取
 * 常量加载完整 playground demo（近 2000 行渲染与视图模型依赖）。
 * 语义与负载定义仍在 pet-playground-action-orchestration-workflow-demo，
 * demo 从这里导入并再导出，保持既有导入路径不变。
 */
export const ACTION_WORKFLOW_NAVIGATE_EVENT = 'pet-action-workflow:navigate-editor';
export const ACTION_WORKFLOW_BEHAVIOR_EVENT = 'pet-action-workflow:update-behavior';
export const ACTION_WORKFLOW_TRIGGER_EVENT = 'pet-action-workflow:update-trigger';
export const ACTION_WORKFLOW_SPEECH_POSE_EVENT = 'pet-action-workflow:update-speech-pose';
export const ACTION_WORKFLOW_DELETE_EVENT = 'pet-action-workflow:delete-action';
export const ACTION_WORKFLOW_LINES_EVENT = 'pet-action-workflow:update-lines';
export const ACTION_WORKFLOW_LINE_TRIAL_EVENT = 'pet-action-workflow:trial-line';
export const ACTION_WORKFLOW_EDIT_CLIP_EVENT = 'pet-action-workflow:edit-clip';
