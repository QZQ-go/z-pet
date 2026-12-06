ID: ZP-2026-0199
Kind: decision
Priority: P2
Title: Decide external chat file link behavior
Owner: qzq
Created: 2026-12-06
Updated: 2026-12-06
Scope: chat, assistant, native-opener
Related: docs/KB/decisions/0004-companion-assistant-workspace-and-permissions.md

# Decide external chat file link behavior

## Decision needed

Decide which assistant-produced local file links the chat window should open or reveal when their targets are outside the current workspace. The rule must cover source files read during a task, files created or edited by structured tools, and files created or moved by shell commands whose target path is not currently recorded as an output.

The product direction and ADR 0004 make access to external resources a supported assistant capability. They do not explicitly settle which external paths may be opened from a Markdown link in chat. Current implementation restrictions are evidence about runtime behavior, not by themselves an accepted policy decision.

## Current facts

- `assistant_open_result` and `assistant_reveal_result` route through `checked_result_path` in `src-tauri/src/commands/assistant/mod.rs`.
- The checker accepts safe-to-open files in the current workspace, successfully recorded external `created` / `updated` operation paths, and recorded backups. A read-only external source path and a shell target not recorded as an output fail with `result-not-found`.
- Structured external writes record their actual target path. Shell operation records retain the working directory and a workspace output log, not arbitrary files created or moved by the command.
- Pi's file and shell tools can access external files subject to the current task, operating-system access and platform-specific execution boundaries. This is separate from the native chat-link opener.
- Existing harnesses exercise external reads, searches, writes and shell renames, but do not establish the intended chat-link policy for those external targets.
- The current chat UI reports all open / reveal failures as if the file may have moved or been deleted, so policy rejection is not distinguished from a missing file or opener failure.

## Acceptance

- Record a maintainer decision in ADR 0004 or another designated decision document without treating current implementation behavior as prior approval.
- Update product and architecture documents to match the chosen link policy and its relationship to external file access.
- Implement and test the chosen path / operation evidence rules for opening and revealing links, including a clear user-facing failure when a target is outside the accepted scope.
- Cover Windows and macOS through native tests or harnesses where the opener behavior differs by platform.

## References

- [Product direction](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)
- [Assistant product behavior](../../product/桌宠助理产品说明.md)
- [Assistant workspace architecture](../../architecture/ai/companion-assistant-workspace.done.md)
- [Pi operation baseline](../done/ZP-2026-0049-assistant-pi-operation-baseline.md)
