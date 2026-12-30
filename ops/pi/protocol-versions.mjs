// Chat v13 lets the session binding mark the suite's main chat (`companion`),
// which compacts its history by capacity instead of by model window
// (ZP-2026-0226). Catalog and operations are versioned separately.
// v14 adds ephemeral main-chat observations and strict tool-free touch replies.
export const PROTOCOL_VERSION = 14;
export const CATALOG_PROTOCOL_VERSION = 7;
export const OPERATION_PROTOCOL_VERSION = 7;
