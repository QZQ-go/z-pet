// The session kernel needs Pi's append-only store and compaction helpers. The
// package root would pull the whole coding agent (TUI, MCP, Codemode, undici)
// into the shipped bundle, so this surface re-exports the required 1.5.2 modules
// instead. The relative path bypasses the package `exports` map on purpose:
// the SDK version is pinned and the build manifest hashes every file reached
// from here.
export { parseSessionEntries, SessionManager } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js";
export { compact, estimateTokens as estimateCompactionTokens, prepareCompaction } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction.js";
export { formatFileOperations } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/utils.js";
export { convertToLlm } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/messages.js";
