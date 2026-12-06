import {
  closeSync, constants, fsyncSync, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync, writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { IMAGE_TOOL_NAMES } from "./file-tools.mjs";
import { OPERATION_PROTOCOL_VERSION } from "./protocol-versions.mjs";
import { parseSessionEntries, SessionManager } from "./pi-session-surface.mjs";
import { ATTEMPT_ENTRY } from "./session-turn.mjs";

export const FORK_BYTE_LIMIT = 64 * 1024 * 1024;

const sessionId = /^[A-Za-z0-9_-]{1,128}$/;
const recordId = /^[A-Za-z0-9._:-]{1,128}$/;
const entryId = /^(?:[a-f0-9]{8}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const attachmentReference = /^zpet-attachment:[A-Za-z0-9._:-]{1,128}\/[A-Za-z0-9._:-]{1,128}$/;

function matches(value, pattern) {
  return typeof value === "string" && pattern.test(value);
}

export function validateSessionForkRequest(value) {
  const { source, target, attempts, directory } = value ?? {};
  if (value?.version !== OPERATION_PROTOCOL_VERSION || value.operation !== "fork-session"
    || !matches(value.requestId, recordId)
    || typeof directory !== "string" || directory.length > 1024 || !isAbsolute(directory)
    || !matches(source?.id, sessionId) || !matches(target?.id, sessionId) || source.id === target.id
    || typeof source.file !== "string" || source.file.length > 240 || /[\\/\u0000-\u001f]/.test(source.file)
    || !source.file.endsWith(`_${source.id}.jsonl`) || target.file !== `fork_${target.id}.jsonl`
    || !matches(target.stage, new RegExp(`^\\.fork-${target.id}-[a-f0-9]{32}\\.tmp$`))
    || !matches(source.leaf, entryId) || !matches(source.attemptId, recordId)
    || !Array.isArray(attempts) || attempts.length === 0) throw new Error("invalid-fork-request");
  for (const attempt of attempts) {
    if (!attempt || ![attempt.sourceAttemptId, attempt.attemptId, attempt.submissionId, attempt.messageId]
      .every((id) => matches(id, recordId))
      || (attempt.retryOf != null && !matches(attempt.retryOf, recordId))) throw new Error("invalid-fork-attempt");
    const text = attempt.attachmentText;
    if (text != null && (typeof text.original !== "string" || !text.original
      || typeof text.replacement !== "string" || !text.replacement
      || !Number.isSafeInteger(text.userTextBytes) || text.userTextBytes < 0)) throw new Error("invalid-fork-attachment-text");
    if (attempt.attachmentRefs != null && (!Array.isArray(attempt.attachmentRefs) || attempt.attachmentRefs.some((ref) =>
      !matches(ref?.original, attachmentReference) || !matches(ref?.replacement, attachmentReference)))) {
      throw new Error("invalid-fork-attachment-refs");
    }
  }
  return value;
}

function effectivePath(manager, leaf) {
  const path = [];
  const visited = new Set();
  let id = leaf;
  while (id !== null) {
    const entry = manager.getEntry(id);
    if (!entry || visited.has(id)) throw new Error("invalid-fork-boundary");
    visited.add(id);
    path.push(entry);
    id = entry.parentId;
  }
  return path.reverse();
}

function replaceUserAttachmentText(content, text) {
  const replace = (body) => {
    const bytes = Buffer.from(body);
    if (bytes.length <= text.userTextBytes) return body;
    const suffix = bytes.subarray(text.userTextBytes).toString();
    const separator = suffix === `\n${text.original}` ? "\n" : "";
    if (suffix !== `${separator}${text.original}`) throw new Error("fork-attachment-text-mismatch");
    return `${bytes.subarray(0, text.userTextBytes).toString()}${separator}${text.replacement}`;
  };
  // Vision routes keep their image blocks and have no generated text suffix.
  return typeof content === "string" ? replace(content) : content.map((part) =>
    part.type === "text" ? { ...part, text: replace(part.text) } : part);
}

function rewriteMessage(message, attachmentText, references) {
  if (message.role === "user" && attachmentText) {
    return { ...message, content: replaceUserAttachmentText(message.content, attachmentText) };
  }
  if (message.role === "assistant" && references.size) {
    return { ...message, content: message.content.map((part) => {
      if (part.type !== "toolCall" || !IMAGE_TOOL_NAMES.includes(part.name)) return part;
      const path = references.get(part.arguments?.path);
      return path ? { ...part, arguments: { ...part.arguments, path } } : part;
    }) };
  }
  if (message.role === "toolResult" && IMAGE_TOOL_NAMES.includes(message.toolName)) {
    const path = references.get(message.details?.path);
    if (!path) return message;
    const original = JSON.stringify(message.details);
    const details = { ...message.details, path };
    const content = message.content.map((part) => part.type === "text" && part.text === original
      ? { ...part, text: JSON.stringify(details) } : part);
    return { ...message, content, details };
  }
  return message;
}

function finishAttempt(attempt, reply) {
  if (!attempt?.sawUser || attempt.openCalls.size || reply?.message?.role !== "assistant"
    || !["stop", "length"].includes(reply.message.stopReason)
    || reply.message.content.some((part) => part.type === "toolCall")) throw new Error("fork-attempt-incomplete");
  return { ...attempt.cursors, leaf: reply.id };
}

function copyPath(path, sourceAttemptId, attempts) {
  const mapped = new Map();
  const references = new Map();
  for (const attempt of attempts) {
    if (mapped.has(attempt.sourceAttemptId)) throw new Error("duplicate-fork-attempt");
    mapped.set(attempt.sourceAttemptId, attempt);
    for (const { original, replacement } of attempt.attachmentRefs ?? []) {
      if (references.has(original) && references.get(original) !== replacement) throw new Error("duplicate-fork-reference");
      references.set(original, replacement);
    }
  }
  const cursors = [];
  let previous;
  let current;
  const entries = path.map((entry) => {
    const parent = previous;
    previous = entry;
    if (entry.type === "custom" && entry.customType === ATTEMPT_ENTRY) {
      if (current) cursors.push(finishAttempt(current, parent));
      const id = entry.data?.attemptId;
      const attempt = mapped.get(id);
      if (!attempt) throw new Error("fork-attempt-unmapped");
      mapped.delete(id);
      current = {
        cursors: { sourceAttemptId: id, marker: entry.id, branchFrom: entry.parentId },
        attachmentText: attempt.attachmentText,
        openCalls: new Set(),
        sawUser: false,
      };
      return { ...entry, data: {
        attemptId: attempt.attemptId, submissionId: attempt.submissionId,
        messageId: attempt.messageId, retryOf: attempt.retryOf ?? null,
      } };
    }
    if (!current || entry.type !== "message") throw new Error("invalid-fork-entry");
    const message = entry.message;
    if (!current.sawUser) {
      if (message.role !== "user") throw new Error("fork-attempt-missing-user");
      current.sawUser = true;
    } else if (message.role === "assistant") {
      for (const part of message.content) if (part.type === "toolCall") current.openCalls.add(part.id);
    } else if (message.role !== "toolResult" || !current.openCalls.delete(message.toolCallId)) {
      throw new Error("invalid-fork-message");
    }
    return { ...entry, message: rewriteMessage(message, current.attachmentText, references) };
  });
  if (mapped.size || current?.cursors.sourceAttemptId !== sourceAttemptId) throw new Error("fork-attempt-mismatch");
  cursors.push(finishAttempt(current, path.at(-1)));
  return { entries, cursors };
}

// The host creates a fresh inode and publishes it after receiving the cursor
// map. A child that outlives a killed host cannot create or publish a session.
export function prepareSessionFork({ directory, source, target, attempts }) {
  const sourcePath = join(directory, source.file);
  const sourceStat = lstatSync(sourcePath);
  if (!sourceStat.isFile() || sourceStat.size === 0 || sourceStat.size > FORK_BYTE_LIMIT) throw new Error("invalid-fork-source");
  // SessionManager.open repairs a missing final newline in place. Parse into
  // an in-memory manager so even an interrupted tail leaves the source intact.
  const sourceEntries = parseSessionEntries(readFileSync(sourcePath, "utf8"));
  const [sourceHeader] = sourceEntries;
  if (sourceHeader?.type !== "session" || sourceHeader.id !== source.id
    || typeof sourceHeader.cwd !== "string" || !isAbsolute(sourceHeader.cwd)) throw new Error("fork-session-identity-mismatch");
  const manager = SessionManager.inMemory(sourceHeader.cwd, undefined, sourceEntries);
  const path = effectivePath(manager, source.leaf);
  const { entries, cursors } = copyPath(path, source.attemptId, attempts);
  const header = SessionManager.inMemory(manager.getCwd(), { id: target.id }).getHeader();
  // Pi entry IDs are scoped to the file. Preserving them also preserves every
  // parent link. The copied attempt markers carry the target's product IDs.
  const staging = openSync(join(directory, target.stage), constants.O_RDWR | (constants.O_NOFOLLOW ?? 0));
  try {
    if (!fstatSync(staging).isFile()) throw new Error("invalid-fork-stage");
    let size = 0;
    for (const entry of [{ ...header, timestamp: path.at(-1).timestamp }, ...entries]) {
      const line = `${JSON.stringify(entry)}\n`;
      size += Buffer.byteLength(line);
      if (size > FORK_BYTE_LIMIT) throw new Error("fork-session-budget");
      writeFileSync(staging, line);
    }
    ftruncateSync(staging, size);
    fsyncSync(staging);
  } finally {
    closeSync(staging);
  }
  return { file: target.file, attempts: cursors };
}
