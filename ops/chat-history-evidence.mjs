const SESSION = "history-e2e-session-5";
const GUIDE = "builtin/zpet-guide";
const REFERENCE = "references/chat-history.md";
const QUESTION = "今天第一次聊天时，我说的计划是什么？";
const MARKERS = [
  ["selected-first", "青禾 4821"],
  ...[2, 3, 4].map((index) => [`unselected-${index}`, `UNSELECTED_SESSION_${index}_PRIVATE_BODY`]),
];
const WORK_TOOLS = new Set(["read", "ls", "grep", "find", "write", "edit", "bash", "list_directory", "search_text", "read_text_file", "create_text_file", "update_text_file"]);

function textContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((part) => part?.type === "text").map((part) => textContent(part.text)).join("\n");
  if (content && typeof content === "object") return JSON.stringify(content);
  return "";
}

function parsed(value) {
  try { return typeof value === "string" ? JSON.parse(value) : value && typeof value === "object" ? value : undefined; } catch { return undefined; }
}

function incomplete(value, remaining = { nodes: 50_000 }) {
  if (--remaining.nodes < 0) return true;
  if (typeof value === "string") return /\[(?:truncated|(?:[a-z]+ )?omitted)\]/.test(value);
  if (!value || typeof value !== "object") return false;
  if (value.omitted || value.truncated === true || value._truncated === true) return true;
  return Object.values(value).some((child) => incomplete(child, remaining));
}

function safeHistoryPath(value) {
  if (typeof value !== "string" || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "zpet-history:" || url.host || url.hash
      || !/^\/(?:sessions(?:\/history-e2e-session-[1-5](?:\/messages\/history-e2e-(?:user|reply)-[1-4])?)?)?$/.test(url.pathname)) return undefined;
    const seen = new Set();
    let queryRedacted = false;
    for (const [key, item] of [...url.searchParams]) {
      if (seen.has(key)) return undefined;
      seen.add(key);
      if (key === "revision" ? !/^[a-f0-9]{64}$/.test(item)
        : key === "kind" ? !["companion", "work"].includes(item)
        : ["from", "to", "day"].includes(key) ? !/^\d{4}-\d{2}-\d{2}$/.test(item)
          : ["page", "chunk", "size"].includes(key) ? !/^\d{1,9}$/.test(item)
            || Number(item) > (key === "page" ? 1_000_000 : key === "chunk" ? 100_000_000 : 100_000) || key === "size" && Number(item) === 0
            : key === "literal" || key === "ignoreCase" ? !["true", "false"].includes(item)
              : key === "pattern" ? !item.trim() || Buffer.byteLength(item) > 512 || /[\u0000-\u001f\u007f]/.test(item) : true) return undefined;
      if (key === "pattern") {
        url.searchParams.set(key, "[query omitted]");
        queryRedacted = true;
      }
    }
    if (seen.has("day") && (url.searchParams.get("kind") !== "companion" || seen.has("from") || seen.has("to"))) return undefined;
    return queryRedacted ? url.href : value;
  } catch { return undefined; }
}

function callsAndResults(messages) {
  const calls = [];
  for (const [index, message] of messages.entries()) {
    if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) continue;
    for (const call of message.tool_calls) {
      if (call?.type !== "function" || typeof call.id !== "string") continue;
      const resultIndex = messages.findIndex((item) => item.role === "tool" && item.tool_call_id === call.id);
      const result = resultIndex >= 0 ? parsed(textContent(messages[resultIndex].content)) : undefined;
      calls.push({ index, name: call.function?.name, arguments: parsed(call.function?.arguments), resultIndex, result });
    }
  }
  return calls;
}

/** Project synthetic-only diagnostics into fixed checks and low-sensitivity facts. */
export function summarizeHistoryEvidence(diagnostics) {
  const requests = diagnostics.requests.filter((request) => request.sessionId === SESSION);
  const request = requests.length === 1 ? requests[0] : undefined;
  const events = request?.events ?? [];
  const rounds = events.filter((event) => event.stage === "worker-diagnostic" && event.data?.stage === "provider.request")
    .map((event) => ({ modelTurn: event.data.detail?.modelTurn, messages: event.data.detail?.body?.messages }));
  const readable = rounds.length > 0 && rounds.every((round) => Number.isSafeInteger(round.modelTurn)
    && round.modelTurn >= 1 && Array.isArray(round.messages) && !incomplete(round.messages));
  const messages = readable ? rounds.at(-1).messages : [];
  const calls = callsAndResults(messages);
  const guides = calls.filter((call) => call.name === "skills_load" && call.arguments?.skillId === GUIDE
    && call.resultIndex > call.index && call.result?.ok === true && call.result?.skillId === GUIDE);
  const references = calls.filter((call) => call.name === "skills_read_reference"
    && call.arguments?.skillId === GUIDE && call.arguments?.path === REFERENCE
    && call.resultIndex > call.index && call.result?.ok === true && call.result?.skillId === GUIDE && call.result?.path === REFERENCE);
  const work = calls.filter((call) => WORK_TOOLS.has(call.name));
  const history = work.filter((call) => safeHistoryPath(call.arguments?.path));
  const firstHistory = history[0];
  const source = (call) => /^zpet-history:\/sessions\/history-e2e-session-1(?:\/|\?)/.test(call.arguments?.path ?? "");
  const turnFacts = readable ? rounds.map((round) => {
    const text = JSON.stringify(round.messages);
    return { modelTurn: round.modelTurn, messageCount: round.messages.length,
      historyMarkers: MARKERS.filter(([, marker]) => text.includes(marker)).map(([name]) => name) };
  }) : [];
  const fromSelectedSource = readable && rounds.every((round, index) => !turnFacts[index].historyMarkers.includes("selected-first")
    || callsAndResults(round.messages).some((call) => source(call) && call.result?.ok === true
      && JSON.stringify(call.result).includes(MARKERS[0][1])));
  const firstUser = rounds[0]?.messages?.findLast((message) => message.role === "user");
  const coverageWarnings = request?.coverage?.warnings ?? [];
  // Tool schema/header omissions do not erase complete captured message arrays.
  const relevantCoverage = !diagnostics.coverage?.warnings?.some((warning) => !warning.startsWith("Incomplete evidence:"))
    && !coverageWarnings.some((warning) => warning !== "Capture contains explicit omission or truncation markers; detailed content is incomplete.")
    && !events.some((event) => event.stage === "capture-limit" || event.data?.stage === "diagnostic.truncated");
  const checks = [
    { id: "evidence:one-completed-pi-request", ok: requests.length === 1 && request?.outcome === "completed" && request?.backend === "pi" },
    { id: "evidence:provider-message-capture-complete", ok: readable && relevantCoverage },
    { id: "evidence:plain-natural-question", ok: textContent(firstUser?.content) === QUESTION },
    { id: "evidence:exact-chat-history-guide-loaded", ok: guides.length > 0 },
    { id: "evidence:exact-chat-history-reference-loaded", ok: references.length > 0 },
    { id: "evidence:guide-result-before-history-query", ok: !!firstHistory && references.some((reference) =>
      reference.resultIndex < firstHistory.index && guides.some((guide) => guide.resultIndex < reference.index)) },
    { id: "evidence:history-only-logical-read-tools", ok: history.length > 0 && work.length === history.length && history.every((call) => ["ls", "grep", "read"].includes(call.name)) },
    { id: "evidence:successful-history-list-and-first-read", ok: history.some((call) => call.name === "ls" && call.result?.ok === true)
      && history.some((call) => call.name === "read" && source(call) && call.result?.ok === true && textContent(call.result?.content).includes(MARKERS[0][1])) },
    { id: "evidence:no-history-body-in-initial-request", ok: turnFacts.length > 0 && turnFacts[0].historyMarkers.length === 0 },
    { id: "evidence:selected-fact-enters-later-request", ok: turnFacts.slice(1).some((round) => round.historyMarkers.includes("selected-first")) && fromSelectedSource },
    { id: "evidence:no-unselected-body-in-any-request", ok: turnFacts.length > 0 && turnFacts.every((round) => round.historyMarkers.every((marker) => marker === "selected-first")) },
  ];
  return { status: checks.every((check) => check.ok) ? "chat-history-evidence-ok" : "chat-history-evidence-failed", checks,
    requestCount: requests.length, providerTurns: turnFacts,
    loadedChatHistoryGuide: guides.length > 0 ? GUIDE : null,
    loadedChatHistoryReference: references.length > 0 ? REFERENCE : null,
    historyTools: history.map((call) => ({ tool: call.name, path: safeHistoryPath(call.arguments.path), ok: call.result?.ok === true })),
    coverage: { relevantComplete: readable && relevantCoverage, warningCount: (diagnostics.coverage?.warnings?.length ?? 0) + coverageWarnings.length,
      incompleteProviderTurns: rounds.filter((round) => !Array.isArray(round.messages) || incomplete(round.messages))
        .map((round) => Number.isSafeInteger(round.modelTurn) ? round.modelTurn : null),
      incompleteMessages: rounds.flatMap((round) => Array.isArray(round.messages) ? round.messages.flatMap((message, index) => incomplete(message)
        ? [{ modelTurn: Number.isSafeInteger(round.modelTurn) ? round.modelTurn : null, index,
          contentCharacters: textContent(message.content).length, toolCallsIncomplete: incomplete(message.tool_calls) }] : []) : []) } };
}
