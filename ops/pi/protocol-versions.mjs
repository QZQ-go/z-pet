// Chat v13 lets the session binding mark the suite's main chat (`companion`),
// which compacts its history by capacity instead of by model window
// (ZP-2026-0226). Catalog and operations are versioned separately.
export const PROTOCOL_VERSION = 13;
export const CATALOG_PROTOCOL_VERSION = 7;
export const OPERATION_PROTOCOL_VERSION = 7;
