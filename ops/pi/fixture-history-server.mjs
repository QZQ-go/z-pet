import { createServer } from "node:http";
import { once } from "node:events";

function chunk(delta, finishReason = null) {
  return `data: ${JSON.stringify({ id: "chatcmpl-history-native", object: "chat.completion.chunk", created: 1_700_000_000, model: "history-loopback", choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`;
}

// Drive the actual Pi worker via its normal HTTP provider, including the WebView harness.
export async function startHistoryFixture(mode) {
  const webview = mode === "webview";
  const prefix = webview ? "history-e2e-" : "history-";
  const companion = mode === "companion";
  let index = 0;
  let skillId;
  let selectedSession;
  let selectedMessage;
  const server = createServer(async (incoming, response) => {
    try {
      if (incoming.url !== "/v1/chat/completions") throw new Error("fixture-endpoint");
      let raw = "";
      for await (const fragment of incoming) raw += fragment;
      const body = JSON.parse(raw);
      if (!body.stream || body.model !== "history-loopback") throw new Error("fixture-request");
      if (raw.includes("UNSELECTED_SESSION_") || raw.includes("OTHER_SUITE_PRIVATE_BODY")) throw new Error("fixture-history-leak");
      const tools = body.messages.filter((message) => message.role === "tool");
      if (tools.length !== index) throw new Error("fixture-round");
      const previous = index ? JSON.parse(tools.at(-1).content) : undefined;
      if (previous && !previous.ok) throw new Error("fixture-tool-failure");
      let name;
      let args;
      switch (index) {
        case 0:
          if (raw.includes("青禾 4821") || body.messages.at(-1).content.includes("$chat-history")) throw new Error("fixture-initial-history");
          if (!body.messages.some((message) => message.role === "system" && message.content.includes("zpet-history:/"))) throw new Error("fixture-history-guidance");
          if (mode === "none") break;
          name = "skills_list"; args = {};
          break;
        case 1:
          skillId = previous.skills.find((skill) => skill.name === "zpet-guide" && skill.diagnostic === "ready")?.skillId;
          if (!skillId || skillId !== "builtin/zpet-guide" || previous.externalDiscovery !== false) throw new Error("fixture-skill-discovery");
          name = "skills_load"; args = { skillId };
          break;
        case 2:
          if (previous.skillId !== skillId || !previous.body.includes("references/chat-history.md")) throw new Error("fixture-skill-load");
          name = "skills_read_reference"; args = { skillId, path: "references/chat-history.md" };
          break;
        case 3:
          if (previous.skillId !== skillId || previous.path !== "references/chat-history.md" || !previous.content.includes("zpet-history:/")) throw new Error("fixture-history-reference");
          name = "ls";
          args = { path: companion ? "zpet-history:/sessions?kind=companion&day=2026-10-10"
            : webview ? "zpet-history:/sessions?kind=work" : "zpet-history:/" };
          break;
        case 4: {
          const entries = previous.entries.filter((entry) => entry.sessionId);
          if (entries.length !== (companion ? 1 : 5) || entries[0].sessionId !== prefix + "session-1") throw new Error("fixture-session-order");
          if (companion && (entries[0].kind !== "companion" || "day" in entries[0])) throw new Error("fixture-companion-kind");
          if (webview && entries.some((entry) => entry.kind !== "work")) throw new Error("fixture-kind");
          selectedSession = entries[0].path;
          name = "grep"; args = { path: selectedSession, pattern: "计划", literal: true, context: 0 };
          break;
        }
        case 5:
          selectedMessage = previous.matches.find((match) => match.messageId === prefix + "user-1")?.path;
          if (!selectedMessage) throw new Error("fixture-message-locator");
          name = "read"; args = { path: selectedMessage, offset: 1, limit: 4 };
          break;
        case 6:
          if (!previous.content.includes("青禾 4821") || !selectedMessage.startsWith("zpet-history:/")) throw new Error("fixture-read-fact");
          break;
        default: throw new Error("fixture-extra-round");
      }
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      if (name) {
        if (!body.tools.some((tool) => tool.function.name === name)) throw new Error("fixture-missing-tool");
        response.write(chunk({ tool_calls: [{ index: 0, id: `history-call-${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }));
        response.end(`${chunk({}, "tool_calls")}data: [DONE]\n\n`);
      } else {
        response.end(`${chunk({ content: mode === "none" ? "我还需要一点线索。" : `第一次聊天的计划是周三 15:00 在青竹书店和林舟确认展架方案，代号青禾 4821。来源：${selectedMessage}` })}${chunk({}, "stop")}data: [DONE]\n\n`);
      }
      index++;
    } catch (error) {
      if (webview && /^fixture-[a-z-]+$/.test(error.message)) console.error(error.message);
      if (!response.headersSent) response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "Synthetic native history fixture failed" } }));
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseURL: `http://127.0.0.1:${server.address().port}/v1`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
