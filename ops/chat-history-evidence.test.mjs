import { describe, expect, it } from "vitest";
import { summarizeHistoryEvidence } from "./chat-history-evidence.mjs";

const QUESTION = "今天第一次聊天时，我说的计划是什么？";
const FACT = "周三在青竹书店确认计划，代号青禾 4821。";
const PATH = `zpet-history:/sessions/history-e2e-session-1?revision=${"a".repeat(64)}`;

function call(id, name, args) {
  return { role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] };
}
function result(id, value) { return { role: "tool", tool_call_id: id, content: JSON.stringify(value) }; }

function fixture() {
  const initial = [{ role: "system", content: "Synthetic test prompt. sk-private-test-token" }, { role: "user", content: QUESTION }];
  const guide = [...initial, call("guide", "skills_load", { skillId: "builtin/zpet-guide" }),
    result("guide", { ok: true, skillId: "builtin/zpet-guide", body: "PRIVATE_GUIDE_BODY" })];
  const reference = [...guide, call("reference", "skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/chat-history.md" }),
    result("reference", { ok: true, skillId: "builtin/zpet-guide", path: "references/chat-history.md", content: "PRIVATE_REFERENCE_BODY" })];
  const listing = [...reference, call("list", "ls", { path: "zpet-history:/" }),
    result("list", { ok: true, entries: [{ sessionId: "history-e2e-session-1", path: PATH }] })];
  const reading = [...listing, call("read", "read", { path: PATH, offset: 1, limit: 4 }), result("read", { ok: true, content: FACT })];
  return { coverage: { complete: true, warnings: [] }, requests: [{ sessionId: "history-e2e-session-5", outcome: "completed", backend: "pi",
    coverage: { complete: true, warnings: [] }, events: [initial, guide, reference, listing, reading].map((messages, index) => ({ stage: "worker-diagnostic",
      data: { stage: "provider.request", detail: { modelTurn: index + 1, body: { messages, tools: [{ description: "UNRETAINED_TOOL_SCHEMA" }] } } } })) }] };
}

function checked(evidence, id) { return evidence.checks.find((check) => check.id === id).ok; }

describe("synthetic chat-history model evidence projection", () => {
  it("proves exact loaded Skill, ordered logical tools and bounded source entry without retaining bodies", () => {
    const report = summarizeHistoryEvidence(fixture());
    expect(report.status).toBe("chat-history-evidence-ok");
    expect(report.loadedChatHistoryGuide).toBe("builtin/zpet-guide");
    expect(report.loadedChatHistoryReference).toBe("references/chat-history.md");
    expect(report.coverage.incompleteProviderTurns).toEqual([]);
    expect(report.historyTools).toEqual([{ tool: "ls", path: "zpet-history:/", ok: true }, { tool: "read", path: PATH, ok: true }]);
    expect(report.providerTurns.map((turn) => turn.historyMarkers)).toEqual([[], [], [], [], ["selected-first"]]);
    const raw = JSON.stringify(report);
    for (const privateValue of [QUESTION, FACT, "sk-private-test-token", "PRIVATE_GUIDE_BODY", "PRIVATE_REFERENCE_BODY", "UNRETAINED_TOOL_SCHEMA"]) expect(raw).not.toContain(privateValue);
  });

  it("rejects a different successful Skill load", () => {
    const data = fixture();
    for (const event of data.requests[0].events.slice(1)) {
      event.data.detail.body.messages[2] = call("guide", "skills_load", { skillId: "builtin/zpet-character-production" });
      event.data.detail.body.messages[3] = result("guide", { ok: true, skillId: "builtin/zpet-character-production", body: "OTHER_GUIDE" });
    }
    const report = summarizeHistoryEvidence(data);
    expect(checked(report, "evidence:exact-chat-history-guide-loaded")).toBe(false);
    expect(report.loadedChatHistoryGuide).toBeNull();
  });

  it("accepts embedded JSON structured by the normal native diagnostic sanitizer", () => {
    const data = fixture();
    for (const event of data.requests[0].events) {
      for (const message of event.data.detail.body.messages) {
        if (message.role === "tool" && typeof message.content === "string") message.content = JSON.parse(message.content);
        for (const item of message.tool_calls ?? []) {
          if (typeof item.function.arguments === "string") item.function.arguments = JSON.parse(item.function.arguments);
        }
      }
    }
    expect(summarizeHistoryEvidence(data).status).toBe("chat-history-evidence-ok");
  });

  it("accepts native size and search continuation fields while omitting query text from reports", () => {
    const data = fixture();
    const messages = data.requests[0].events.at(-1).data.detail.body.messages;
    const nativePath = `${PATH}&size=6`;
    messages[8] = call("read", "read", { path: nativePath, offset: 1, limit: 6 });
    expect(summarizeHistoryEvidence(data).historyTools.at(-1).path).toBe(nativePath);
    expect(summarizeHistoryEvidence(data).status).toBe("chat-history-evidence-ok");
    messages[8] = call("read", "read", { path: `${nativePath}&page=1&chunk=4&pattern=PRIVATE_QUERY_BODY&literal=true&ignoreCase=false` });
    const report = summarizeHistoryEvidence(data);
    expect(checked(report, "evidence:history-only-logical-read-tools")).toBe(true);
    expect(JSON.stringify(report)).not.toContain("PRIVATE_QUERY_BODY");
    expect(report.historyTools.at(-1).path).toContain("pattern=%5Bquery+omitted%5D");
  });

  it("keeps only recognized history scopes in the redacted evidence", () => {
    const data = fixture();
    const messages = data.requests[0].events.at(-1).data.detail.body.messages;
    for (const filter of ["kind=work", "kind=companion&day=2026-12-24"]) {
      const path = `${PATH}&${filter}`;
      messages[8] = call("read", "read", { path });
      expect(summarizeHistoryEvidence(data).historyTools.at(-1).path).toBe(path);
    }
    for (const filter of ["kind=PRIVATE", "day=2026-12-24", "kind=work&day=2026-12-24", "kind=companion&day=2026-12-24&from=2026-12-24"]) {
      messages[8] = call("read", "read", { path: `${PATH}&${filter}` });
      expect(checked(summarizeHistoryEvidence(data), "evidence:history-only-logical-read-tools")).toBe(false);
    }
  });

  it("rejects history calls constructed before the guide result", () => {
    const data = fixture();
    const messages = data.requests[0].events.at(-1).data.detail.body.messages;
    [messages[5], messages[6]] = [messages[6], messages[5]];
    expect(checked(summarizeHistoryEvidence(data), "evidence:guide-result-before-history-query")).toBe(false);
  });

  it("requires the exact successful reference and matching tool call id", () => {
    for (const replacement of [
      result("other-call", { ok: true, skillId: "builtin/zpet-guide", path: "references/chat-history.md" }),
      result("reference", { ok: true, skillId: "builtin/zpet-guide", path: "references/app-operations.md" }),
      result("reference", { ok: false, code: "reference-not-found" }),
    ]) {
      const data = fixture();
      data.requests[0].events.at(-1).data.detail.body.messages[5] = replacement;
      expect(checked(summarizeHistoryEvidence(data), "evidence:exact-chat-history-reference-loaded")).toBe(false);
      expect(summarizeHistoryEvidence(data).status).toBe("chat-history-evidence-failed");
    }
  });

  it("rejects a reference called before the guide result", () => {
    const data = fixture();
    const messages = data.requests[0].events.at(-1).data.detail.body.messages;
    [messages[3], messages[4]] = [messages[4], messages[3]];
    expect(checked(summarizeHistoryEvidence(data), "evidence:guide-result-before-history-query")).toBe(false);
  });

  it("reports the marker name and fails when an unselected body reaches any provider request", () => {
    const data = fixture();
    const messages = data.requests[0].events.at(-1).data.detail.body.messages;
    messages.at(-1).content = JSON.stringify({ ok: true, content: `${FACT} UNSELECTED_SESSION_2_PRIVATE_BODY` });
    const report = summarizeHistoryEvidence(data);
    expect(checked(report, "evidence:no-unselected-body-in-any-request")).toBe(false);
    expect(report.providerTurns.at(-1).historyMarkers).toEqual(["selected-first", "unselected-2"]);
    expect(JSON.stringify(report)).not.toContain("UNSELECTED_SESSION_2_PRIVATE_BODY");
  });

  it("fails closed for missing terminal evidence or truncated provider messages", () => {
    const terminalMissing = fixture();
    terminalMissing.requests[0].coverage.warnings.push("No recorded request-end event; this may be active, interrupted or incompletely captured.");
    expect(checked(summarizeHistoryEvidence(terminalMissing), "evidence:provider-message-capture-complete")).toBe(false);
    const truncated = fixture();
    truncated.requests[0].events[0].data.detail.body.messages[0].content += "[truncated]";
    const report = summarizeHistoryEvidence(truncated);
    expect(report.status).toBe("chat-history-evidence-failed");
    expect(report.providerTurns).toEqual([]);
  });

  it("accepts irrelevant schema omissions only when provider message evidence remains complete", () => {
    const data = fixture();
    data.coverage.warnings.push("Incomplete evidence: temporary-synthetic-file");
    data.requests[0].coverage.warnings.push("Capture contains explicit omission or truncation markers; detailed content is incomplete.");
    data.requests[0].events[0].data.detail.body.tools = ["[truncated]"];
    expect(summarizeHistoryEvidence(data).status).toBe("chat-history-evidence-ok");
  });

  it("does not include unsafe logical path arguments in the report", () => {
    const data = fixture();
    const messages = data.requests[0].events.at(-1).data.detail.body.messages;
    messages[8] = call("read", "read", { path: `${PATH}&apiKey=private-path-token` });
    const report = summarizeHistoryEvidence(data);
    expect(checked(report, "evidence:history-only-logical-read-tools")).toBe(false);
    expect(JSON.stringify(report)).not.toContain("private-path-token");
  });
});
