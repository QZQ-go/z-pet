// v7: adds the optional request flags imageTools / imageAnalysis and the
// tool-result frame's dedicated image channel (ZP-2026-0159 A/C). Both ends
// pin the version; a mismatch fails the request instead of downgrading
// silently.
export const PROTOCOL_VERSION = 7;
export const CATALOG_PROTOCOL_VERSION = 7;
export const OPERATION_PROTOCOL_VERSION = 7;
