import { describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseSignature, signedVersionOf, verifyMinisign } from './minisign.mjs';

const FIXTURES = new URL('../../src-tauri/tests/fixtures/updater/', import.meta.url);
const fixture = (name) => readFileSync(new URL(name, FIXTURES));

const PUBKEY = fixture('pubkey.b64').toString('utf8').trim();
const PACKAGE = fixture('package.bin');
const SIGNATURE = fixture('package.sig.b64').toString('utf8').trim();
const KEY_ID = Buffer.from('0123456789abcdef', 'hex');

function wrap(lines) {
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8').toString('base64');
}

/**
 * Builds minisign-shaped keys and signatures from an ephemeral Ed25519 pair, so
 * both algorithms can be exercised without a real signing key.
 */
function syntheticKeyPair(algorithm = 'ED') {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const rawPublic = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const pubkey = wrap([
    'untrusted comment: minisign public key 0123456789ABCDEF',
    Buffer.concat([Buffer.from('Ed', 'latin1'), KEY_ID, rawPublic]).toString('base64'),
  ]);
  const signWith = (data, trustedComment) => {
    const payload = algorithm === 'ED' ? createHash('blake2b512').update(data).digest() : data;
    const blob = Buffer.concat([Buffer.from(algorithm, 'latin1'), KEY_ID, sign(null, payload, privateKey)]);
    return wrap([
      'untrusted comment: signature from an ephemeral test key',
      blob.toString('base64'),
      `trusted comment: ${trustedComment}`,
      sign(null, blob, privateKey).toString('base64'),
    ]);
  };
  return { pubkey, signWith };
}

describe('minisign verification', () => {
  it('accepts the repository updater fixture and reports its signed version', () => {
    const result = verifyMinisign({ pubkey: PUBKEY, signature: SIGNATURE, data: PACKAGE });
    expect(result.ok).toBe(true);
    expect(result.algorithm).toBe('ED');
    expect(result.signedVersion).toBe('0.2.0');
  });

  it('rejects tampered bytes with the same signature', () => {
    const result = verifyMinisign({ pubkey: PUBKEY, signature: SIGNATURE, data: fixture('package.tampered.bin') });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('signature-invalid');
  });

  it('rejects a signature from another key', () => {
    const result = verifyMinisign({
      pubkey: PUBKEY,
      signature: fixture('package.foreign-key.sig.b64').toString('utf8').trim(),
      data: PACKAGE,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('signature-key-mismatch');
  });

  it('rejects malformed signatures instead of throwing', () => {
    const malformed = verifyMinisign({ pubkey: PUBKEY, signature: 'not base64 !!', data: PACKAGE });
    expect(malformed.ok).toBe(false);
    expect(malformed.code).toBe('signature-malformed');

    const truncated = verifyMinisign({
      pubkey: PUBKEY,
      signature: Buffer.from('untrusted comment: x\nAAAA\ntrusted comment: y\nAAAA\n', 'utf8').toString('base64'),
      data: PACKAGE,
    });
    expect(truncated.ok).toBe(false);
    expect(truncated.code).toBe('signature-malformed');
  });

  it('verifies an unprehashed Ed signature from an ephemeral key', () => {
    const { pubkey, signWith } = syntheticKeyPair('Ed');
    const data = Buffer.from('release payload', 'utf8');
    const result = verifyMinisign({ pubkey, signature: signWith(data, 'timestamp:1\tversion:1.0.0'), data });
    expect(result.ok).toBe(true);
    expect(result.algorithm).toBe('Ed');
    expect(result.signedVersion).toBe('1.0.0');
  });

  it('verifies a prehashed ED signature from an ephemeral key', () => {
    const { pubkey, signWith } = syntheticKeyPair('ED');
    const data = Buffer.from('release payload', 'utf8');
    const result = verifyMinisign({ pubkey, signature: signWith(data, 'timestamp:1'), data });
    expect(result.ok).toBe(true);
    expect(result.algorithm).toBe('ED');
    expect(verifyMinisign({
      pubkey,
      signature: signWith(data, 'timestamp:1'),
      data: Buffer.from('other payload', 'utf8'),
    }).ok).toBe(false);
  });

  it('reads the version field only when the signer recorded one', () => {
    expect(signedVersionOf('timestamp:1\tfile:x')).toBeNull();
    expect(signedVersionOf('timestamp:1\tfile:x\tversion:0.2.2-test.2')).toBe('0.2.2-test.2');
    expect(signedVersionOf(null)).toBeNull();
  });

  it('exposes the parsed signature contract', () => {
    const parsed = parseSignature(SIGNATURE);
    expect(parsed.finding).toBeNull();
    expect(parsed.signature.algorithm).toBe('ED');
    expect(parsed.signature.trustedComment).toContain('version:0.2.0');
  });
});
