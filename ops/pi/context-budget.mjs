import { estimateContextTokens, estimateMessageTokens } from "@earendil-works/pi-ai/utils/estimate";
import { estimateCompactionTokens } from "./pi-session-surface.mjs";

const DEFAULT_MODEL_CONTEXT_WINDOW = 128128;
const MAX_ASSISTANT_CONTEXT_RESERVE = 10_000;
const COMPACT_TOOL_METADATA_WINDOW = 32_768;
// A main chat (ZP-2026-0226) is compacted by the size of its effective history
// long before the model window fills: earlier turns and tool results beyond
// this budget become one model summary while the most recent raw turns stay.
// Both values are internal experiments tuned on loopback replays; the window
// protection below still fires first on a small model window.
const COMPANION_HISTORY_BUDGET_TOKENS = 32_000;
const COMPANION_KEEP_RECENT_TOKENS = 8_000;

export function isPositiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function automaticOutputBudget(contextWindow) {
  const quarterContext = Math.max(1, Math.floor(contextWindow / 4));
  const tiers = contextWindow >= 400000 ? [64000, 32000, 24000, 16000, 8000] : [32000, 24000, 16000, 8000];
  return tiers.find((tier) => tier <= quarterContext) ?? quarterContext;
}

function resolveOutputBudget(request, contextWindow, modelOutputLimit) {
  if (request.maxOutputTokens !== undefined) return request.maxOutputTokens;
  const configured = request.modelMaxOutputTokens ?? modelOutputLimit;
  const validConfiguredLimit = configured !== undefined && configured <= Math.floor(contextWindow * 0.4);
  const budget = validConfiguredLimit ? configured : automaticOutputBudget(contextWindow);
  return Math.min(budget, modelOutputLimit ?? budget);
}

function contextTextContent(message) {
  if (typeof message?.content === "string") return message.content;
  if (!Array.isArray(message?.content)) return "";
  return message.content.map((part) => {
    if (part?.type === "text" && typeof part.text === "string") return part.text;
    if (part?.type === "thinking" && typeof part.thinking === "string") return part.thinking;
    if (part?.type === "toolCall") return JSON.stringify(part.arguments ?? {});
    return "";
  }).join(" ");
}

function countCjk(text) {
  let count = 0;
  for (const character of text) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(character)) count++;
  }
  return count;
}

function resolveCompactionKeepRecentTokens(messages, targetTokens) {
  let characters = 0;
  let cjk = 0;
  for (const message of messages) {
    const text = contextTextContent(message);
    characters += text.length;
    cjk += countCjk(text);
  }
  // Pi 1.5.2's deterministic cut-point estimator charges four characters
  // per token. Convert our CJK-aware target back to that estimator's units so
  // Japanese/Chinese history does not retain several times the intended budget.
  const cjkExpansion = characters > 0 ? 1 + (3 * cjk) / characters : 1;
  return Math.max(256, Math.min(20_000, Math.floor(targetTokens / cjkExpansion)));
}

function estimateProjectedHistoryTokens(messages) {
  // A previous provider total includes that turn's system prompt and tools.
  // Neither belongs in the raw history budget, and either can change on send.
  let tokens = 0;
  let cjk = 0;
  for (const message of messages) {
    tokens += estimateMessageTokens(message);
    cjk += countCjk(contextTextContent(message));
  }
  return tokens + Math.ceil(cjk * 0.75);
}

export function estimateConservativeContextTokens(messages, convertToLlm = (value) => value) {
  const effectiveMessages = convertToLlm(messages);
  const estimate = estimateContextTokens(effectiveMessages);
  // Pi's generic estimator assumes 3.5 characters per token. Chinese prose
  // often consumes closer to one token per CJK code point. Keep Pi's valid
  // provider usage intact and adjust only messages added since that usage.
  const start = estimate.lastUsageIndex === null ? 0 : estimate.lastUsageIndex + 1;
  let cjk = 0;
  for (let index = start; index < effectiveMessages.length; index++) {
    cjk += countCjk(contextTextContent(effectiveMessages[index]));
  }
  return { ...estimate, tokens: estimate.tokens + Math.ceil(cjk * 0.75), cjkCharacters: cjk };
}

export function compactToolMetadata(tool) {
  if (tool.name === "skills_load" || tool.name === "skills_read_reference") return tool;
  const parameters = JSON.parse(JSON.stringify(tool.parameters, (key, value) =>
    key === "description" && typeof value === "string" ? undefined : value));
  const purpose = tool.description.split(/(?<=[.!?])\s/u, 1)[0];
  const descriptionLimit = 115;
  const description = purpose.length > descriptionLimit
    ? purpose.slice(0, purpose.lastIndexOf(" ", descriptionLimit))
    : purpose;
  return { ...tool, description, parameters };
}

export function resolveTurnContextBudget(request, { catalogContextWindow, modelOutputLimit, hasWorkTools }) {
  const contextWindow = Math.min(
    request.modelContextWindow ?? catalogContextWindow ?? DEFAULT_MODEL_CONTEXT_WINDOW,
    catalogContextWindow ?? Infinity,
  );
  const outputBudget = resolveOutputBudget(request, contextWindow, modelOutputLimit);
  const compactTools = request.appTools && contextWindow <= COMPACT_TOOL_METADATA_WINDOW;
  const assistantReserve = compactTools ? Math.floor(contextWindow / 8) : MAX_ASSISTANT_CONTEXT_RESERVE;
  const needsAssistantReserve = hasWorkTools && request.maxOutputTokens === undefined && contextWindow > assistantReserve;
  const compactionReserve = Math.min(contextWindow - 1, Math.max(
    2_048, outputBudget + assistantReserve + 1_024, Math.floor(contextWindow / 8),
  ));
  return { contextWindow, outputBudget, compactTools, assistantReserve, needsAssistantReserve, compactionReserve };
}

export function estimateTurnInputTokens(context, convertToLlm, needsAssistantReserve) {
  if (convertToLlm) return estimateConservativeContextTokens(context.messages, convertToLlm).tokens;
  return needsAssistantReserve ? estimateContextTokens(context).tokens : 0;
}

export function resolveAvailableOutputBudget({ outputBudget, needsAssistantReserve, contextWindow, assistantReserve }, inputTokens) {
  return needsAssistantReserve
    ? Math.min(outputBudget, Math.max(1, contextWindow - inputTokens - assistantReserve))
    : outputBudget;
}

export function planSessionCompaction(
  { contextWindow, outputBudget, assistantReserve, compactionReserve },
  { requiredTokens, requiredSystem, currentUser, projectedHistory, sessionHistory, candidate, companion },
) {
  const historyTokens = estimateProjectedHistoryTokens(projectedHistory);
  // Preserve Pi's usage-based guard (including CJK after its last
  // usage sample) if it puts the request closer to the model limit.
  const estimated = Math.max(requiredTokens + historyTokens,
    estimateConservativeContextTokens([requiredSystem, ...projectedHistory, currentUser].filter(Boolean)).tokens);
  // This preflight runs before Agent converts messages to provider wire
  // form, so the live loop array can be replaced after compaction. The
  // margin covers system/tool framing and tokenizer variance, especially
  // for Chinese text where the generic estimate is optimistic.
  const compactionSafetyMargin = Math.min(4_096, Math.max(1_024, Math.floor(assistantReserve / 2)));
  const preflightThreshold = Math.max(1, contextWindow - outputBudget - compactionSafetyMargin);
  // The window trigger counts the whole request. A main chat also has a
  // budget for its effective history alone (everything but the fixed
  // prompt, tool declarations and the current question), so a long chat
  // is summarized while the window still has ample room. Whichever fires
  // first compacts once; on a small window the window trigger still wins.
  const windowTrigger = estimated >= preflightThreshold;
  const companionTrigger = companion && historyTokens >= COMPANION_HISTORY_BUDGET_TOKENS;
  if (!windowTrigger && !companionTrigger) return undefined;

  const retainedHeadroom = Math.max(0, contextWindow - compactionReserve - 3_000);
  const windowKeepRecent = Math.floor(Math.min(contextWindow / 4, retainedHeadroom) * 0.75);
  // The companion budget keeps a smaller raw tail than the window path,
  // still bounded by what the window path would keep for this model.
  // Pi counts backwards from the new question. In capacity mode
  // reserve it separately so a long question cannot displace the
  // entire recent conversation while the window still has room.
  const keepRecentTokens = companionTrigger && !windowTrigger
    ? estimateCompactionTokens(currentUser) + resolveCompactionKeepRecentTokens(sessionHistory,
      Math.min(COMPANION_KEEP_RECENT_TOKENS, windowKeepRecent))
    : resolveCompactionKeepRecentTokens(candidate, windowKeepRecent);
  return {
    keepRecentTokens,
    trigger: windowTrigger ? "window" : "companion-budget",
    estimated,
    historyTokens,
  };
}
