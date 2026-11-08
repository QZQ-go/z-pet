// Native protocol tests only. The application never starts this worker.
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { PROTOCOL_VERSION } from "./agent.mjs";

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const emit = (event) => process.stdout.write(`${JSON.stringify({ version: PROTOCOL_VERSION, event })}\n`);
emit({ type: "ready", sdk: "1.3.0", node: "24.0.0" });
const { mode, args, question } = JSON.parse((await lines.next()).value);
if (mode === "skills-list-then-load") {
  if (typeof question !== "string" || question.includes("$")) process.exit(1);
  emit({ type: "tool-call", id: "tool-1", name: "skills_list", arguments: {} });
  const listed = JSON.parse((await lines.next()).value);
  if (listed.version !== PROTOCOL_VERSION || listed.type !== "tool-result" || listed.id !== "tool-1") process.exit(1);
  const guide = listed.result.skills?.find((skill) => skill.name === "zpet-guide");
  if (!listed.result.ok || listed.result.externalDiscovery !== false || !guide) process.exit(1);
  emit({ type: "tool-call", id: "tool-2", name: "skills_load", arguments: { skillId: guide.skillId } });
  const loaded = JSON.parse((await lines.next()).value);
  if (loaded.version !== PROTOCOL_VERSION || loaded.type !== "tool-result" || loaded.id !== "tool-2") process.exit(1);
  if (!loaded.result.ok || loaded.result.skillId !== guide.skillId || typeof loaded.result.body !== "string") process.exit(1);
  if (!loaded.result.body.includes("references/skills-and-storage.md")) process.exit(1);
  emit({ type: "tool-call", id: "tool-3", name: "skills_read_reference", arguments: { skillId: guide.skillId, path: "references/skills-and-storage.md" } });
  const reference = JSON.parse((await lines.next()).value);
  if (reference.version !== PROTOCOL_VERSION || reference.type !== "tool-result" || reference.id !== "tool-3") process.exit(1);
  if (!reference.result.ok || reference.result.skillId !== guide.skillId || reference.result.path !== "references/skills-and-storage.md") process.exit(1);
  const answer = reference.result.content.split("\n").find((line) => line.includes("external global Skill policy is off by default") && line.includes("~/.agents/skills"));
  if (!answer) process.exit(1);
  emit({ type: "text-delta", delta: JSON.stringify({
    question,
    skillId: loaded.result.skillId,
    fingerprint: loaded.result.fingerprint,
    bodyTruncated: loaded.result.bodyTruncated,
    externalDiscovery: listed.result.externalDiscovery,
    answer,
  }) });
  emit({ type: "completed" });
  process.stdin.destroy();
  process.exit(0);
}
if (mode === "read-then-skills-list") {
  emit({ type: "tool-call", id: "tool-1", name: "read", arguments: args?.read ?? { path: "config" } });
  const first = JSON.parse((await lines.next()).value);
  if (first.version !== PROTOCOL_VERSION || first.type !== "tool-result" || first.id !== "tool-1") process.exit(1);
  emit({ type: "tool-call", id: "tool-2", name: "skills_list", arguments: {} });
  const second = JSON.parse((await lines.next()).value);
  if (second.version !== PROTOCOL_VERSION || second.type !== "tool-result" || second.id !== "tool-2") process.exit(1);
  emit({ type: "text-delta", delta: JSON.stringify(second.result) });
  emit({ type: "completed" });
  process.stdin.destroy();
  process.exit(0);
}
if (mode === "view-image") {
  // ZP-2026-0159 B: the host must execute the broker-side read and answer
  // with the metadata JSON plus the frame's dedicated image channel.
  emit({ type: "tool-call", id: "tool-1", name: "view_image", arguments: { path: args?.path ?? "fixture.png" } });
  const result = JSON.parse((await lines.next()).value);
  if (result.version !== PROTOCOL_VERSION || result.type !== "tool-result" || result.id !== "tool-1") process.exit(1);
  if (!result.result?.ok || result.result.code !== "viewed" || !result.result.mimeType || !result.result.width) process.exit(1);
  if (result.image?.mimeType !== result.result.mimeType || typeof result.image?.data !== "string" || !result.image.data) process.exit(1);
  const delivered = Buffer.from(result.image.data, "base64");
  const validSignature = result.image.mimeType === "image/jpeg"
    ? delivered.length >= 3 && delivered[0] === 0xff && delivered[1] === 0xd8 && delivered[2] === 0xff
    : result.image.mimeType === "image/png"
      ? delivered.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : false;
  if (!validSignature) process.exit(1);
  emit({ type: "text-delta", delta: JSON.stringify({
    width: result.result.width,
    height: result.result.height,
    mimeType: result.image.mimeType,
    imageBytes: delivered.length,
  }) });
  emit({ type: "completed" });
  process.stdin.destroy();
  process.exit(0);
}
if (mode === "analyze-image") {
  // ZP-2026-0159 C: the delegated analysis answers with metadata plus one
  // bounded text field; the frame never carries an image channel.
  emit({ type: "tool-call", id: "tool-1", name: "analyze_image", arguments: { path: args?.path ?? "fixture.png", prompt: args?.prompt ?? "描述这张图" } });
  const result = JSON.parse((await lines.next()).value);
  if (result.version !== PROTOCOL_VERSION || result.type !== "tool-result" || result.id !== "tool-1") process.exit(1);
  if (result.image !== undefined) process.exit(1);
  if (!result.result?.ok || result.result.code !== "analyzed" || typeof result.result.analysis !== "string" || !result.result.analysis) process.exit(1);
  emit({ type: "text-delta", delta: result.result.analysis });
  emit({ type: "completed" });
  process.stdin.destroy();
  process.exit(0);
}
if (mode === "analyze-image-unconfigured") {
  // No frozen route: the tool call must end in one clear terminal code.
  emit({ type: "tool-call", id: "tool-1", name: "analyze_image", arguments: { path: args?.path ?? "fixture.png", prompt: args?.prompt ?? "描述这张图" } });
  const result = JSON.parse((await lines.next()).value);
  if (result.version !== PROTOCOL_VERSION || result.type !== "tool-result" || result.id !== "tool-1") process.exit(1);
  if (result.image !== undefined) process.exit(1);
  if (result.result?.ok !== false || result.result.code !== "image-analysis-unconfigured") {
    process.stderr.write(`unexpected analyze result: ${JSON.stringify(result)}\n`);
    process.exit(1);
  }
  emit({ type: "text-delta", delta: JSON.stringify(result.result) });
  emit({ type: "completed" });
  process.stdin.destroy();
  process.exit(0);
}
if (mode === "cancel-before-tool") {
  emit({ type: "text-delta", delta: "Preparing a file." });
  // Allow the receiver to request cancellation before the tool frame exists.
  await pause(100);
}
const appToolName = mode.startsWith("app-tool:") ? mode.slice("app-tool:".length) : "app_list_capabilities";
const name = mode === "wrong-tool" ? "shell" : mode.startsWith("pet-action") ? "suggest_pet_action" : mode.startsWith("app-tool") ? appToolName : "create_text_file";
emit({ type: "tool-call", id: mode === "wrong-id" ? "tool-2" : "tool-1", name, arguments: args });
const result = JSON.parse((await lines.next()).value);
if (result.version !== PROTOCOL_VERSION || result.type !== "tool-result" || result.id !== "tool-1") process.exit(1);
if (mode === "replay") emit({ type: "tool-call", id: "tool-1", name: "create_text_file", arguments: args });
emit({ type: "text-delta", delta: JSON.stringify(result.result) });
emit({ type: "completed" });
process.stdin.destroy();
