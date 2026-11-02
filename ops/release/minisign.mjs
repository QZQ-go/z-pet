#!/usr/bin/env node

import { createHash, createPublicKey, verify } from 'node:crypto';

/**
 * Ed25519 verification of minisign signatures for release artifacts.
 *
 * The installed client verifies every downloaded package with the updater
 * public key embedded in `tauri.conf.json` before it hands the bytes to the
 * platform installer. A release gate that only compares SHA-256 digests would
 * happily announce a package the client later refuses, so the publish path
 * reaches the same conclusion here instead of trusting a self-produced hash
 * list.
 *
 * Both minisign algorithms are supported: `Ed` signs the raw payload and `ED`
 * signs the BLAKE2b-512 digest. Only the artifact signature is checked;
 * minisign's second (global) signature covers the trusted comment through
 * libsodium's streaming Ed25519ph, which Node's OpenSSL backend does not
 * expose. The trusted comment stays informational input for the version
 * binding, never the proof that the bytes are authentic.
 */

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const SIGNATURE_LENGTH = 74;

function finding(code, message) {
  return { ok: false, code, message };
}

function decodeBase64Text(encoded, label) {
  if (typeof encoded !== 'string') return { text: null, error: `${label} must be a string` };
  const compact = encoded.replace(/\s+/g, '');
  if (!compact) return { text: null, error: `${label} is empty` };
  const buffer = Buffer.from(compact, 'base64');
  if (!buffer.length) return { text: null, error: `${label} is not valid base64` };
  if (buffer.toString('base64').replace(/=+$/, '') !== compact.replace(/=+$/, '')) {
    return { text: null, error: `${label} is not valid base64` };
  }
  return { text: buffer.toString('utf8'), error: null };
}

/** Splits minisign text into its comment lines and payload lines. */
function splitSignatureText(text) {
  const lines = text.split('\n').map((line) => line.trimEnd());
  const untrusted = lines.find((line) => line.startsWith('untrusted comment: ')) ?? null;
  const trustedIndex = lines.findIndex((line) => line.startsWith('trusted comment: '));
  const payload = lines.filter((line) => line && !line.startsWith('untrusted comment: ')
    && !line.startsWith('trusted comment: '));
  return {
    untrustedComment: untrusted ? untrusted.slice('untrusted comment: '.length) : null,
    trustedComment: trustedIndex >= 0
      ? lines[trustedIndex].slice('trusted comment: '.length)
      : null,
    payload,
  };
}

/**
 * Decodes the base64-wrapped minisign public key that ships in
 * `plugins.updater.pubkey`.
 */
export function parsePublicKey(encoded) {
  const decoded = decodeBase64Text(encoded, 'updater public key');
  if (decoded.error) return { key: null, finding: finding('signature-malformed', decoded.error) };
  const lines = decoded.text.split('\n').map((line) => line.trimEnd()).filter(Boolean);
  const payload = lines.find((line) => !line.startsWith('untrusted comment: '));
  if (!payload) return { key: null, finding: finding('signature-malformed', 'public key has no payload line') };
  const blob = Buffer.from(payload, 'base64');
  if (blob.length !== 42) {
    return { key: null, finding: finding('signature-malformed', `public key payload must be 42 bytes, received ${blob.length}`) };
  }
  const algorithm = blob.subarray(0, 2).toString('latin1');
  if (algorithm !== 'Ed') {
    return { key: null, finding: finding('signature-algorithm-unsupported', `public key algorithm ${JSON.stringify(algorithm)} is not minisign`) };
  }
  return {
    key: {
      keyId: blob.subarray(2, 10).toString('hex'),
      raw: blob.subarray(10, 42),
      untrustedComment: lines.find((line) => line.startsWith('untrusted comment: '))
        ?.slice('untrusted comment: '.length) ?? null,
    },
    finding: null,
  };
}

/** Decodes the base64-wrapped minisign signature stored as `<artifact>.sig`. */
export function parseSignature(encoded) {
  const decoded = decodeBase64Text(encoded, 'updater signature');
  if (decoded.error) return { signature: null, finding: finding('signature-malformed', decoded.error) };
  const parts = splitSignatureText(decoded.text);
  const payload = parts.payload[0];
  if (!payload) return { signature: null, finding: finding('signature-malformed', 'signature has no payload line') };
  const blob = Buffer.from(payload, 'base64');
  if (blob.length !== SIGNATURE_LENGTH) {
    return { signature: null, finding: finding('signature-malformed', `signature payload must be 74 bytes, received ${blob.length}`) };
  }
  const algorithm = blob.subarray(0, 2).toString('latin1');
  if (algorithm !== 'Ed' && algorithm !== 'ED') {
    return { signature: null, finding: finding('signature-algorithm-unsupported', `signature algorithm ${JSON.stringify(algorithm)} is not minisign`) };
  }
  if (!parts.trustedComment) {
    return { signature: null, finding: finding('signature-malformed', 'signature is missing its minisign trusted comment') };
  }
  return {
    signature: {
      algorithm,
      keyId: blob.subarray(2, 10).toString('hex'),
      bytes: blob.subarray(10, 74),
      trustedComment: parts.trustedComment,
      untrustedComment: parts.untrustedComment,
    },
    finding: null,
  };
}

function ed25519Verify(rawKey, message, signature) {
  const key = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, rawKey]),
    format: 'der',
    type: 'spki',
  });
  return verify(null, message, key, signature);
}

/**
 * Verifies `data` against one base64-wrapped minisign signature with the
 * updater public key. Returns a finding-style result; a bad signature is an
 * answer, not an exception.
 */
export function verifyMinisign({ pubkey, signature, data, keyId = null }) {
  const parsedKey = parsePublicKey(pubkey);
  if (parsedKey.finding) return parsedKey.finding;
  const parsedSignature = parseSignature(signature);
  if (parsedSignature.finding) return parsedSignature.finding;
  const key = parsedKey.key;
  const sig = parsedSignature.signature;
  if (keyId && key.keyId !== keyId) {
    return finding('signature-key-mismatch', `expected key ${keyId}, updater key is ${key.keyId}`);
  }
  if (key.keyId !== sig.keyId) {
    return finding('signature-key-mismatch', `signature was issued by key ${sig.keyId}, updater key is ${key.keyId}`);
  }
  let signed;
  if (sig.algorithm === 'ED') {
    signed = createHash('blake2b512').update(data).digest();
  } else {
    signed = Buffer.isBuffer(data) ? data : Buffer.from(data);
  }
  let verified = false;
  try {
    verified = ed25519Verify(key.raw, signed, sig.bytes);
  } catch (error) {
    return finding('signature-invalid', `unable to run the Ed25519 check: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!verified) {
    return finding('signature-invalid', 'signature does not match the artifact bytes');
  }
  return {
    ok: true,
    code: null,
    message: null,
    keyId: key.keyId,
    algorithm: sig.algorithm,
    trustedComment: sig.trustedComment,
    signedVersion: signedVersionOf(sig.trustedComment),
  };
}

/** Reads the `version:` field the signer may record in the trusted comment. */
export function signedVersionOf(trustedComment) {
  if (typeof trustedComment !== 'string') return null;
  const field = trustedComment.split('\t').find((part) => part.startsWith('version:'));
  if (!field) return null;
  return field.slice('version:'.length).trim() || null;
}
