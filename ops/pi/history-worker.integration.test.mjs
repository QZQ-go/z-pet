import { PROTOCOL_VERSION } from "./agent.mjs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { validateAppToolResult } from "./app-tools.mjs";
import { validateFileResult } from "./file-tools.mjs";

const date = "2026-10-10";
const question = "今天第一次聊天时，我说的计划是什么？";
const fact = "周三 15:00 在青竹书店和林舟确认展架方案，代号青禾 4821。";
const revision = "d".repeat(64);
const sessionPath = (id) => `zpet-history:/sessions/${id}?revision=${revision}`;
const messagePath = `zpet-history:/sessions/session-1/messages/user-1?revision=${revision}`;
const sessions = Array.from({ length: 5 }, (_, index) => ({
  id: `session-${index + 1}`,
  title: "今天的计划",
  firstUserAt: `${date}T0${index}:00:00Z`,
  body: index === 0 ? `第一次的计划：${fact}` : index === 4 ? question : `UNSELECTED_SESSION_${index + 1}_PRIVATE_BODY`,
}));

function skillResults() {
  const raw = readFileSync(new URL("../../src-tauri/resources/skills/zpet-guide/SKILL.md", import.meta.url), "utf8");
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const reference = readFileSync(new URL("../../src-tauri/resources/skills/zpet-guide/references/chat-history.md", import.meta.url), "utf8");
  const skill = { skillId: "builtin/zpet-guide", name: "zpet-guide", description: "Route z-pet operations and saved conversation questions.", sourceKind: "builtin", diagnostic: "ready", hasScripts: false };
  return {
    skills_list: validateAppToolResult("skills_list", { ok: true, code: "ok", externalDiscovery: false, skills: [skill], sources: [] }),
    skills_load: validateAppToolResult("skills_load", {
      ok: true, code: "ok", skillId: skill.skillId, name: skill.name, description: skill.description,
      sourceKind: "builtin", diagnostic: "ready", fingerprint: createHash("sha256").update(raw).digest("hex"), body, bodyTruncated: false, nextOffset: null,
    }),
    skills_read_reference: validateAppToolResult("skills_read_reference", {
      ok: true, code: "ok", skillId: skill.skillId, path: "references/chat-history.md",
      fingerprint: createHash("sha256").update(raw).digest("hex"), hash: createHash("sha256").update(reference).digest("hex"),
      content: reference, totalLines: reference.split(/(?<=\n)/u).length, nextOffset: null, truncated: false,
    }),
  };
}

function chunk(delta, finishReason = null) {
  return `data: ${JSON.stringify({ id: "chatcmpl-history", object: "chat.completion.chunk", created: 1_700_000_000, model: "history-loopback", choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`;
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}/v1`;
}

describe("chat history real Pi worker loopback", () => {
  it("loads the bundled Skill and reads one fact from the first of five synthetic sessions", async () => {
    const skill = skillResults();
    const steps = [
      ["skills_list", {}, skill.skills_list],
      ["skills_load", { skillId: "builtin/zpet-guide" }, skill.skills_load],
      ["skills_read_reference", { skillId: "builtin/zpet-guide", path: "references/chat-history.md" }, skill.skills_read_reference],
      ["ls", { path: "zpet-history:/" }, validateFileResult({ ok: true, code: "history-listed", path: "zpet-history:/", entries: sessions.map((session) => ({
        sessionId: session.id, title: session.title, firstUserAt: session.firstUserAt, messageCount: 2, path: sessionPath(session.id),
      })), truncated: false })],
      ["grep", { path: sessionPath("session-1"), pattern: "计划", literal: true, context: 0 }, validateFileResult({
        ok: true, code: "history-searched", path: sessionPath("session-1"), matches: [{ sessionId: "session-1", messageId: "user-1", role: "user", createdAt: sessions[0].firstUserAt, excerpt: sessions[0].body, path: messagePath }], truncated: false,
      })],
      ["read", { path: messagePath, offset: 1, limit: 2 }, validateFileResult({
        ok: true, code: "history-read", path: messagePath, content: `[${sessions[0].firstUserAt}] user user-1\n${sessions[0].body}`, hash: revision, totalLines: 2, nextOffset: null, truncated: false,
      })],
    ];
    const bodies = [];
    const providerErrors = [];
    const server = createServer(async (request, response) => {
      try {
        expect(request.url).toBe("/v1/chat/completions");
        let raw = "";
        for await (const fragment of request) raw += fragment;
        const body = JSON.parse(raw);
        const index = bodies.length;
        bodies.push(body);
        expect(body.stream).toBe(true);
        const toolMessages = body.messages.filter((message) => message.role === "tool");
        expect(toolMessages).toHaveLength(index);
        if (index > 0) expect(JSON.parse(toolMessages.at(-1).content)).toEqual(steps[index - 1][2]);
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        if (index < steps.length) {
          const [name, args] = steps[index];
          expect(body.tools.some((tool) => tool.function.name === name)).toBe(true);
          response.write(chunk({ tool_calls: [{ index: 0, id: `history-call-${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }));
          response.end(`${chunk({}, "tool_calls")}data: [DONE]\n\n`);
        } else {
          expect(index).toBe(steps.length);
          const selected = JSON.parse(toolMessages.at(-1).content);
          expect(selected.content).toContain(fact);
          response.end(`${chunk({ content: `${date} 08:00 的第一次聊天中，你说：${fact} 来源：${messagePath}` })}${chunk({}, "stop")}data: [DONE]\n\n`);
        }
      } catch (error) {
        providerErrors.push(error);
        if (!response.headersSent) response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { message: "Synthetic history fixture assertion failed" } }));
      }
    });
    let child;
    let exited;
    let lines;
    const frames = [];
    const calls = [];
    let stderr = "";
    try {
      const baseUrl = await listen(server);
      child = spawn(process.execPath, [fileURLToPath(new URL("./worker.mjs", import.meta.url))], {
        stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ZPET_CHAT_DIAGNOSTICS: "off" },
      });
      exited = once(child, "close");
      child.stderr.on("data", (fragment) => { stderr += fragment; });
      lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        const frame = JSON.parse(line);
        frames.push(frame);
        if (frame.event.type !== "tool-call") return;
        const call = frame.event;
        const expected = steps[calls.length];
        calls.push(call);
        const result = expected && call.name === expected[0] && JSON.stringify(call.arguments) === JSON.stringify(expected[1])
          ? expected[2] : { ok: false, code: "invalid-arguments" };
        child.stdin.write(`${JSON.stringify({ version: PROTOCOL_VERSION, type: "tool-result", id: call.id, result })}\n`);
      });
      await vi.waitFor(() => expect(frames[0]?.event.type).toBe("ready"), { timeout: 10_000 });
      child.stdin.write(`${JSON.stringify({
        version: PROTOCOL_VERSION, model: "history-loopback", baseUrl, apiKey: "synthetic-history-token",
        assistantContext: "Full pet-chat; suite synthetic-history; local date 2026-10-10; timezone Asia/Shanghai.",
        fileTools: true, webSearch: false, petFeedback: false, appTools: true,
        messages: [{ role: "system", content: "You are the synthetic pet. Follow the current request and discover applicable skills." }, { role: "user", content: question }],
      })}\n`);
      await vi.waitFor(() => expect(frames.at(-1)?.event.type).toBe("completed"), { timeout: 20_000 });
      expect(await exited).toEqual([0, null]);
      expect(providerErrors).toEqual([]);
      expect(stderr).toBe("");
      expect(calls.map((call) => [call.name, call.arguments])).toEqual(steps.map(([name, args]) => [name, args]));
      expect(bodies).toHaveLength(7);
      expect(JSON.stringify(bodies[0])).not.toContain(fact);
      expect(JSON.stringify(bodies[0])).not.toContain("$chat-history");
      const sent = JSON.stringify(bodies);
      for (const session of sessions.slice(1, 4)) expect(sent).not.toContain(session.body);
      for (const call of calls.filter((item) => ["ls", "grep", "read"].includes(item.name))) {
        expect(call.arguments.path).toMatch(/^zpet-history:\//);
      }
      const reply = frames.filter((frame) => frame.event.type === "text-delta").map((frame) => frame.event.delta).join("");
      expect(reply).toContain(fact);
      expect(reply).toContain(messagePath);
      expect(frames.filter((frame) => frame.event.type === "completed")).toHaveLength(1);
    } finally {
      lines?.close();
      if (child && child.exitCode === null) { child.kill("SIGKILL"); await exited; }
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 30_000);
});
