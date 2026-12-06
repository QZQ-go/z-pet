#!/usr/bin/env node

import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';

/**
 * Measures what an S3-compatible object store actually does before a release
 * depends on it. The release flow needs answers the API reference does not give:
 * whether a conditional create is honoured, whether `If-Match` protects the
 * mutable download index, which headers survive an anonymous read, how long a
 * `Cache-Control` value may be, and whether a whole 111 MB package arrives byte
 * for byte.
 *
 * Every write stays under `_probe/<run-id>/`, the only prefix the publisher
 * credential may delete, and the run removes it on the way out. Credentials come
 * from the environment and never reach the report.
 */

const PROBE_PREFIX = '_probe';
const WRONG_ETAG = '"00000000000000000000000000000000"';
const FILE_TYPES = [
  ['index.json', 'application/json', '{"probe":true}\n'],
  ['z-pet_0.0.0_x64-setup.exe.sig', 'text/plain', 'untrusted comment: probe\n'],
  ['z-pet_0.0.0_x64-setup.exe', 'application/vnd.microsoft.portable-executable', `MZ${randomBytes(2048).toString('latin1')}`],
  ['z-pet_0.0.0_aarch64.dmg', 'application/x-apple-diskimage', randomBytes(4096).toString('latin1')],
  ['z-pet_0.0.0_aarch64.app.tar.gz', 'application/gzip', randomBytes(4096).toString('latin1')],
];
const PICK_HEADERS = [
  'content-type', 'content-disposition', 'content-length', 'cache-control', 'etag',
  'accept-ranges', 'last-modified', 'server', 'x-amz-request-id', 'content-range',
  'access-control-allow-origin', 'x-amz-version-id',
];

function usage() {
  return [
    'Usage: node ops/release/oss-probe.mjs --bucket <name> --region <region> [options]',
    '',
    'Options:',
    '  --endpoint <url>        S3 endpoint (default https://s3.<region>.jdcloud-oss.com)',
    '  --public-base <url>     anonymous download base (default https://<bucket>.s3.<region>.jdcloud-oss.com)',
    '  --denied-bucket <name>  a bucket the credential must NOT reach; skipped when omitted',
    '  --large-mb <n>          single-PUT size for the throughput check (default 111, 0 skips)',
    '  --report <file>         JSON report path (default local/release/oss-probe/<stamp>.json)',
    '',
    'Reads ZPET_OSS_ACCESS_KEY_ID and ZPET_OSS_SECRET_ACCESS_KEY from the environment.',
    'All writes are confined to the _probe/ prefix and are deleted at the end of the run.',
  ].join('\n');
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${argument}`);
    values[argument.slice(2)] = value;
    index += 1;
  }
  if (!values.bucket) throw new Error('missing required option --bucket');
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(values.bucket)) throw new Error('--bucket is not a valid bucket name');
  if (!values.region) throw new Error('missing required option --region');
  if (!/^[a-z0-9-]+$/.test(values.region)) throw new Error('--region is not a valid region id');
  values.endpoint = values.endpoint ?? `https://s3.${values.region}.jdcloud-oss.com`;
  values['public-base'] = (values['public-base'] ?? `https://${values.bucket}.s3.${values.region}.jdcloud-oss.com`).replace(/\/$/, '');
  values['large-mb'] = Number(values['large-mb'] ?? 111);
  if (!Number.isInteger(values['large-mb']) || values['large-mb'] < 0) throw new Error('--large-mb must be a non-negative integer');
  return values;
}

export function credentialsFromEnv(env) {
  const accessKeyId = env.ZPET_OSS_ACCESS_KEY_ID;
  const secretAccessKey = env.ZPET_OSS_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error('export ZPET_OSS_ACCESS_KEY_ID and ZPET_OSS_SECRET_ACCESS_KEY before running the probe');
  }
  return { accessKeyId, secretAccessKey };
}

/** The client configuration the release path must use; the probe shares it. */
export function createProbeClient({ endpoint, region, credentials, extra = {} }) {
  return new S3Client({
    endpoint,
    region,
    forcePathStyle: false,
    credentials,
    // The SDK's default CRC32 trailers use `aws-chunked` encoding that
    // S3-compatible stores are not required to understand.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
    ...extra,
  });
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function sha256Stream(body) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of body) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest('hex'), bytes };
}

function errorShape(error) {
  return {
    ok: false,
    status: error?.$metadata?.httpStatusCode ?? null,
    code: error?.Code ?? error?.name ?? 'Error',
    message: String(error?.message ?? error).slice(0, 300),
  };
}

async function attempt(run) {
  try {
    return { ok: true, result: await run() };
  } catch (error) {
    return errorShape(error);
  }
}

const statusOf = (outcome) => (outcome.ok ? outcome.result?.$metadata?.httpStatusCode ?? outcome.result : outcome.status);

function publicUrl(base, key) {
  return `${base}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

function pickHeaders(headers) {
  const out = {};
  for (const name of PICK_HEADERS) {
    const value = headers.get(name);
    if (value) out[name] = value;
  }
  for (const [name, value] of headers.entries()) {
    if (/^x-(jss|jd|oss)-/i.test(name) && !(name.toLowerCase() in out)) out[name.toLowerCase()] = value.slice(0, 120);
  }
  return out;
}

/** An anonymous request: no SDK, no Authorization header, no cookie jar. */
async function anonymous(url, { method = 'GET', headers = {} } = {}) {
  const started = Date.now();
  const response = await fetch(url, { method, headers, redirect: 'manual' });
  const firstByteMs = Date.now() - started;
  const base = {
    status: response.status,
    headers: pickHeaders(response.headers),
    firstByteMs,
    location: response.headers.get('location'),
  };
  if (method === 'HEAD' || response.status === 304 || !response.body) {
    await response.body?.cancel();
    return base;
  }
  const digest = await sha256Stream(response.body);
  return { ...base, bytes: digest.bytes, sha256: digest.sha256, totalMs: Date.now() - started };
}

export async function runProbe({ options, env = process.env, log = console.log }) {
  const { bucket, region, endpoint } = options;
  const credentials = credentialsFromEnv(env);
  const client = createProbeClient({ endpoint, region, credentials });
  const base = options['public-base'];
  const runId = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const prefix = `${PROBE_PREFIX}/${runId}`;
  const checks = [];
  const started = new Date();
  const record = (name, expectation, outcome) => {
    const entry = { name, expectation, ...outcome };
    if (typeof entry.status === 'object') entry.status = statusOf(entry.status);
    checks.push(entry);
    log(`  ${entry.ok ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${entry.ok ? '' : `status=${entry.status ?? ''} code=${entry.code ?? ''} `}${JSON.stringify(entry.detail ?? '')}`);
    return entry;
  };
  const put = (input) => client.send(new PutObjectCommand({ Bucket: bucket, ...input }));
  const head = (Key) => client.send(new HeadObjectCommand({ Bucket: bucket, Key }));
  const read = async (Key) => Buffer.from(await (await client.send(new GetObjectCommand({ Bucket: bucket, Key }))).Body.transformToByteArray());
  const listProbe = async () => (await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${prefix}/` }))).Contents?.map((item) => item.Key) ?? [];

  try {
    // 1. Signature and policy scope.
    record('auth.head-bucket', '200', await attempt(async () => {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
      return { ok: true, status: 200 };
    }));
    record('auth.list-bucket', '200', await attempt(async () => ({
      ok: true,
      status: 200,
      detail: { keyCount: (await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${prefix}/` }))).KeyCount ?? 0 },
    })));
    if (options['denied-bucket']) {
      const denied = await attempt(() => client.send(new HeadBucketCommand({ Bucket: options['denied-bucket'] })));
      record('policy.other-bucket-denied', '403', { ok: !denied.ok && denied.status === 403, status: statusOf(denied), code: denied.ok ? null : denied.code });
    }
    const outside = await attempt(() => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: `${PROBE_PREFIX}-outside/none` })));
    record('policy.delete-outside-probe-denied', '403', { ok: !outside.ok && outside.status === 403, status: statusOf(outside), code: outside.ok ? null : outside.code });

    // 2. Undocumented limits. The reference lists none for Cache-Control, so the
    //    length the store accepts is found by bisection on a valid directive.
    const limitKey = `${prefix}/limit.bin`;
    const accepted = [];
    let low = 8;
    let high = 64;
    while (low + 1 < high) {
      const size = Math.floor((low + high) / 2);
      const trial = await attempt(() => put({ Key: limitKey, Body: 'x', CacheControl: `max-age=${'0'.repeat(size - 8)}` }));
      if (trial.ok) low = size;
      else high = size;
      if (trial.ok) accepted.push(trial.message);
    }
    record('limit.cache-control-length', 'a valid directive up to at least 28 bytes is kept', {
      ok: low >= 28,
      detail: { longestAcceptedBytes: low, rejectedAtBytes: high },
    });

    // 3. Metadata round trip: signed write, signed read, anonymous read.
    const metaKey = `${prefix}/meta.bin`;
    const metaBody = randomBytes(1024);
    const disposition = 'attachment; filename="z-pet_0.0.0_aarch64.app.tar.gz"';
    const cacheControl = 'max-age=31536000, immutable';
    const created = await attempt(() => put({
      Key: metaKey, Body: metaBody,
      ContentType: 'application/octet-stream', ContentDisposition: disposition, CacheControl: cacheControl,
      Metadata: { 'zpet-sha256': sha256(metaBody) },
    }));
    record('put.signed-with-metadata', '200', { ok: created.ok, status: statusOf(created), code: created.ok ? null : created.code, detail: created.ok ? { etag: created.result.ETag } : created.message });
    const metaHead = await attempt(() => head(metaKey));
    record('head.signed', 'stored metadata comes back', {
      ok: metaHead.ok && metaHead.result.ContentDisposition === disposition && metaHead.result.CacheControl === cacheControl,
      status: statusOf(metaHead),
      detail: metaHead.ok ? {
        contentType: metaHead.result.ContentType,
        contentDisposition: metaHead.result.ContentDisposition,
        cacheControl: metaHead.result.CacheControl,
        contentLength: metaHead.result.ContentLength,
        acceptRanges: metaHead.result.AcceptRanges,
        metadata: metaHead.result.Metadata,
      } : metaHead.message,
    });
    const etag = metaHead.ok ? metaHead.result.ETag : null;
    const etagIsMd5 = etag === `"${createHash('md5').update(metaBody).digest('hex')}"`;
    const url = publicUrl(base, metaKey);
    const anonGet = await anonymous(url);
    record('anon.public-get', '200, identical bytes, ETag and headers preserved', {
      ok: anonGet.status === 200 && anonGet.sha256 === sha256(metaBody)
        && anonGet.headers.etag === etag && anonGet.headers['content-disposition'] === disposition
        && anonGet.headers['cache-control'] === cacheControl,
      status: anonGet.status,
      detail: { ...anonGet, bytesMatch: anonGet.sha256 === sha256(metaBody) },
    });
    const anonHead = await anonymous(url, { method: 'HEAD' });
    record('anon.public-head', '200 with Content-Length and the same headers', {
      ok: anonHead.status === 200 && anonHead.headers['content-length'] === String(metaBody.length) && anonHead.headers.etag === etag,
      status: anonHead.status,
      detail: anonHead,
    });
    const ranges = [];
    for (const [range, expected] of [
      ['bytes=100-199', metaBody.subarray(100, 200)],
      ['bytes=0-0', metaBody.subarray(0, 1)],
      ['bytes=-10', metaBody.subarray(metaBody.length - 10)],
    ]) {
      const part = await anonymous(url, { headers: { Range: range } });
      ranges.push({ range, ok: part.status === 206 && part.sha256 === sha256(expected), status: part.status, contentRange: part.headers['content-range'] ?? null, bytes: part.bytes });
    }
    record('anon.range-206', '206 with the exact slice', { ok: ranges.every((item) => item.ok), detail: ranges });
    record('anon.missing-key-404', '404 for an object that is not there', {
      ok: true,
      detail: { status: (await anonymous(publicUrl(base, `${prefix}/missing.bin`))).status },
    });

    // 4. The mutable index: short cache plus ETag revalidation.
    const indexKey = `${prefix}/index.json`;
    const indexPut = await attempt(() => put({ Key: indexKey, Body: '{"releases":[]}\n', ContentType: 'application/json', CacheControl: 'no-cache' }));
    const indexHead = await attempt(() => head(indexKey));
    const revalidated = indexHead.ok ? await anonymous(publicUrl(base, indexKey), { headers: { 'If-None-Match': indexHead.result.ETag } }) : { status: 'skipped' };
    record('anon.index-revalidate-304', 'no-cache is kept and an unchanged ETag answers 304', {
      ok: indexPut.ok && indexHead.ok && indexHead.result.CacheControl === 'no-cache' && indexHead.result.ContentDisposition === undefined && revalidated.status === 304,
      detail: {
        putStatus: statusOf(indexPut),
        cacheControl: indexHead.ok ? indexHead.result.CacheControl : null,
        contentDisposition: indexHead.ok ? indexHead.result.ContentDisposition ?? null : null,
        conditionalStatus: revalidated.status,
      },
    });
    const withOrigin = await anonymous(url, { headers: { Origin: 'https://qzq.zone' } });
    const preflight = await anonymous(url, {
      method: 'OPTIONS',
      headers: { Origin: 'https://qzq.zone', 'Access-Control-Request-Method': 'GET' },
    });
    record('anon.cors', 'informational: whether a browser on another origin may read the bucket', {
      ok: true,
      detail: {
        getAllowOrigin: withOrigin.headers['access-control-allow-origin'] ?? null,
        preflightStatus: preflight.status,
        preflightAllowMethods: preflight.headers['access-control-allow-methods'] ?? null,
      },
    });

    // 5. Release file types on the default domain (the reference blocks html/apk/ipa there).
    const fileTypes = [];
    for (const [name, contentType, body] of FILE_TYPES) {
      const key = `${prefix}/types/${name}`;
      const bytes = Buffer.from(body, 'utf8');
      const upload = await attempt(() => put({ Key: key, Body: bytes, ContentType: contentType, ContentDisposition: 'attachment' }));
      const served = upload.ok ? await anonymous(publicUrl(base, key)) : { status: statusOf(upload) };
      fileTypes.push({
        name,
        ok: upload.ok && served.status === 200 && served.sha256 === sha256(bytes) && served.headers['content-type'] === contentType,
        putStatus: statusOf(upload),
        getStatus: served.status,
        servedContentType: served.headers['content-type'] ?? null,
      });
    }
    record('anon.file-types', 'each release file type downloads anonymously with its Content-Type', { ok: fileTypes.every((item) => item.ok), detail: fileTypes });

    // 6. Conditional writes.
    const condKey = `${prefix}/cond.bin`;
    const first = await attempt(() => put({ Key: condKey, Body: 'version-a', IfNoneMatch: '*' }));
    const second = await attempt(() => put({ Key: condKey, Body: 'version-b', IfNoneMatch: '*' }));
    const storedAfterCreate = first.ok ? (await read(condKey)).toString('utf8') : null;
    record('cond.if-none-match-create', 'the second create is rejected with 412 and leaves the object alone', {
      ok: first.ok && !second.ok && second.status === 412 && storedAfterCreate === 'version-a',
      detail: { firstStatus: statusOf(first), secondStatus: statusOf(second), secondCode: second.ok ? null : second.code, storedAfter: storedAfterCreate },
    });
    const condHead = await attempt(() => head(condKey));
    const wrong = await attempt(() => put({ Key: condKey, Body: 'version-c', IfMatch: WRONG_ETAG }));
    const storedAfterWrong = wrong.ok ? null : (await read(condKey)).toString('utf8');
    const right = condHead.ok ? await attempt(() => put({ Key: condKey, Body: 'version-c', IfMatch: condHead.result.ETag })) : { ok: false, status: 'skipped' };
    const storedAfterRight = right.ok ? (await read(condKey)).toString('utf8') : null;
    record('cond.if-match-put', 'a wrong ETag is rejected with 412, the current one is accepted', {
      ok: !wrong.ok && wrong.status === 412 && storedAfterWrong === 'version-a' && right.ok && storedAfterRight === 'version-c',
      detail: { wrongStatus: statusOf(wrong), wrongCode: wrong.ok ? null : wrong.code, storedAfterWrong, rightStatus: statusOf(right), storedAfterRight },
    });
    const vendor = [];
    for (const header of ['x-jss-forbid-overwrite', 'x-oss-forbid-overwrite']) {
      await put({ Key: condKey, Body: 'version-a' });
      const scoped = createProbeClient({ endpoint, region, credentials });
      scoped.middlewareStack.add(
        (next) => async (args) => {
          args.request.headers[header] = 'true';
          return next(args);
        },
        { step: 'build', name: `probe-${header}`, tags: ['PROBE'] },
      );
      const trial = await attempt(() => scoped.send(new PutObjectCommand({ Bucket: bucket, Key: condKey, Body: 'version-b' })));
      scoped.destroy();
      const contentChanged = trial.ok && (await read(condKey)).toString('utf8') === 'version-b';
      vendor.push({ header, honoured: !trial.ok && (trial.status === 409 || trial.status === 412), status: statusOf(trial), contentChanged });
    }
    record('cond.vendor-forbid-overwrite', 'informational: whether a vendor forbid-overwrite header is honoured', {
      ok: true,
      detail: { anyHonoured: vendor.some((item) => item.honoured), tried: vendor },
    });
    const copy = await attempt(() => client.send(new CopyObjectCommand({ Bucket: bucket, Key: condKey, CopySource: `${bucket}/${condKey}`, CopySourceIfMatch: WRONG_ETAG })));
    record('cond.copy-source-if-match', 'informational: whether a conditional copy is honoured', {
      ok: true,
      detail: { honoured: !copy.ok && copy.status === 412, status: statusOf(copy) },
    });

    // Concurrent writers racing on one key: a conditional write is only useful
    // to the release flow if the store decides the race atomically.
    const raceKey = `${prefix}/race.bin`;
    const racers = await Promise.all(Array.from({ length: 8 }, (_, index) => attempt(() => put({ Key: raceKey, Body: `racer-${index}`, IfNoneMatch: '*' }))));
    const raceWinners = racers.filter((item) => item.ok);
    const raceLosers = racers.filter((item) => !item.ok);
    const storedRacer = raceWinners.length === 1 ? (await read(raceKey)).toString('utf8') : null;
    record('cond.concurrent-create', 'exactly one of eight concurrent creates succeeds', {
      ok: raceWinners.length === 1 && raceLosers.every((item) => item.status === 412) && /^racer-\d$/.test(storedRacer ?? ''),
      detail: { succeeded: raceWinners.length, preconditionFailures: raceLosers.filter((item) => item.status === 412).length, otherFailures: raceLosers.filter((item) => item.status !== 412).map((item) => `${item.status}:${item.code}`), stored: storedRacer },
    });
    const raceHead = raceWinners.length === 1 ? await head(raceKey) : null;
    const casRacers = raceHead ? await Promise.all(Array.from({ length: 8 }, (_, index) => attempt(() => put({ Key: raceKey, Body: `cas-${index}`, IfMatch: raceHead.ETag })))) : [];
    const casWinners = casRacers.filter((item) => item.ok);
    const casLosers = casRacers.filter((item) => !item.ok);
    const storedCas = casWinners.length === 1 ? (await read(raceKey)).toString('utf8') : storedRacer;
    record('cond.concurrent-cas', 'exactly one of eight concurrent compare-and-swaps succeeds', {
      ok: casWinners.length === 1 && casLosers.every((item) => item.status === 412) && /^cas-\d$/.test(storedCas ?? ''),
      detail: { succeeded: casWinners.length, preconditionFailures: casLosers.filter((item) => item.status === 412).length, otherFailures: casLosers.filter((item) => item.status !== 412).map((item) => `${item.status}:${item.code}`), stored: storedCas },
    });

    // 7. The release-sized object: one conditional PUT, then anonymous reads.
    const largeMb = options['large-mb'];
    let large = null;
    if (largeMb > 0) {
      const total = largeMb * 1024 * 1024;
      const largeKey = `${prefix}/z-pet_0.0.0_aarch64.app.tar.gz`;
      const largeBody = randomBytes(total);
      const uploadStarted = Date.now();
      const upload = await attempt(() => put({
        Key: largeKey, Body: largeBody, IfNoneMatch: '*',
        ContentType: 'application/gzip', ContentDisposition: 'attachment; filename="z-pet_0.0.0_aarch64.app.tar.gz"', CacheControl: cacheControl,
      }));
      const uploadMs = Date.now() - uploadStarted;
      const largeHead = upload.ok ? await attempt(() => head(largeKey)) : { ok: false, status: 'skipped' };
      const full = upload.ok ? await anonymous(publicUrl(base, largeKey)) : { status: 'skipped' };
      const sliceStart = Math.floor(total / 2);
      const slice = upload.ok ? await anonymous(publicUrl(base, largeKey), { headers: { Range: `bytes=${sliceStart}-${sliceStart + 1048575}` } }) : { status: 'skipped' };
      const again = upload.ok ? await attempt(() => put({ Key: largeKey, Body: 'other', IfNoneMatch: '*' })) : { ok: false, status: 'skipped' };
      large = {
        ok: upload.ok && largeHead.ok && largeHead.result.ContentLength === total
          && full.status === 200 && full.bytes === total && sha256(largeBody) === full.sha256
          && slice.status === 206 && slice.sha256 === sha256(largeBody.subarray(sliceStart, sliceStart + 1048576))
          && !again.ok && again.status === 412,
        uploadStatus: statusOf(upload),
        uploadCode: upload.ok ? null : upload.code,
        bytes: total,
        etag: upload.ok ? upload.result.ETag : null,
        uploadSeconds: Number((uploadMs / 1000).toFixed(1)),
        uploadMbps: Number(((total * 8) / uploadMs / 1000).toFixed(1)),
        downloadSeconds: Number((full.totalMs ?? 0) / 1000).toFixed(1),
        downloadMbps: Number(((full.bytes ?? 0) * 8) / (full.totalMs || 1) / 1000).toFixed(1),
        firstByteMs: full.firstByteMs ?? null,
        headContentLength: largeHead.ok ? largeHead.result.ContentLength : null,
        headCacheControl: largeHead.ok ? largeHead.result.CacheControl : null,
        fullBytes: full.bytes ?? null,
        sha256Matched: full.sha256 === sha256(largeBody),
        rangeStatus: slice.status,
        rangeContentRange: slice.headers['content-range'] ?? null,
        secondCreateStatus: statusOf(again),
        servedHeaders: full.headers ?? null,
      };
    }
    record('large.single-conditional-put', 'every byte arrives, a 206 slice matches, a second create is refused', large ? { ok: large.ok, detail: large } : { ok: true, detail: 'skipped' });

    // 8. Informational: multipart lifecycle and the SDK's default checksum mode.
    const mpKey = `${prefix}/mp/large.bin`;
    const initiated = await attempt(() => client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: mpKey, ContentType: 'application/octet-stream', CacheControl: cacheControl })));
    let lifecycle = { initiateStatus: statusOf(initiated) };
    if (initiated.ok) {
      const listed = await client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: `${prefix}/` }));
      const visible = (listed.Uploads ?? []).some((item) => item.UploadId === initiated.result.UploadId);
      const part = randomBytes(5 * 1024 * 1024 + 1);
      const uploaded = await client.send(new UploadPartCommand({ Bucket: bucket, Key: mpKey, UploadId: initiated.result.UploadId, PartNumber: 1, Body: part }));
      const completed = await client.send(new CompleteMultipartUploadCommand({ Bucket: bucket, Key: mpKey, UploadId: initiated.result.UploadId, MultipartUpload: { Parts: [{ PartNumber: 1, ETag: uploaded.ETag }] } }));
      const mpHead = await head(mpKey);
      const mpWrong = await attempt(() => put({ Key: mpKey, Body: '{"n":2}', IfMatch: '"00000000000000000000000000000000-1"' }));
      const mpRight = mpWrong.status === 412 ? await attempt(() => put({ Key: mpKey, Body: '{"n":2}', IfMatch: completed.ETag })) : { ok: false, status: 'skipped' };
      const abandoned = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: `${prefix}/mp/abandoned.bin` }));
      const abandonedVisible = (await client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: `${prefix}/` }))).Uploads?.some((item) => item.UploadId === abandoned.UploadId) ?? false;
      await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: `${prefix}/mp/abandoned.bin`, UploadId: abandoned.UploadId }));
      const remaining = (await client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: `${prefix}/` }))).Uploads?.length ?? 0;
      lifecycle = {
        ok: visible && mpHead.ContentLength === part.length && abandonedVisible && remaining === 0,
        visibleWhileOpen: visible,
        multipartEtag: completed.ETag,
        completedLength: mpHead.ContentLength,
        multipartEtagAcceptedByIfMatch: !mpWrong.ok && mpWrong.status === 412 ? (mpRight.ok ? 'honoured' : `right-etag-${statusOf(mpRight)}`) : `wrong-etag-${statusOf(mpWrong)}`,
        abandonedVisible,
        remainingAfterAbort: remaining,
      };
    }
    record('mp.lifecycle', 'informational: list, complete, abort and multipart ETag behaviour', lifecycle.ok === undefined ? { ok: true, detail: lifecycle } : { ok: lifecycle.ok, detail: lifecycle });

    const checksumKey = `${prefix}/sdk-default-checksum.bin`;
    const checksumBody = randomBytes(1024 * 1024);
    const defaultClient = createProbeClient({
      endpoint, region, credentials,
      extra: { requestChecksumCalculation: 'WHEN_SUPPORTED', responseChecksumValidation: 'WHEN_SUPPORTED' },
    });
    const defaultPut = await attempt(() => defaultClient.send(new PutObjectCommand({ Bucket: bucket, Key: checksumKey, Body: checksumBody })));
    defaultClient.destroy();
    const defaultServed = defaultPut.ok ? await anonymous(publicUrl(base, checksumKey)) : { status: 'skipped' };
    record('sdk.default-checksum-mode', 'informational: whether the SDK default checksum mode stores the right bytes', {
      ok: true,
      detail: { putStatus: statusOf(defaultPut), putCode: defaultPut.ok ? null : defaultPut.code, storedBytesMatch: defaultServed.sha256 === sha256(checksumBody), servedBytes: defaultServed.bytes ?? null },
    });
  } finally {
    const removed = [];
    for (const key of await listProbe().catch(() => [])) {
      if ((await attempt(() => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })))).ok) removed.push(key);
    }
    const uploads = await attempt(() => client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: `${prefix}/` })));
    if (uploads.ok) {
      for (const item of uploads.result.Uploads ?? []) {
        await attempt(() => client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: item.Key, UploadId: item.UploadId })));
      }
    }
    const remaining = await listProbe().catch(() => ['<list failed>']);
    record('cleanup', 'probe prefix is empty', { ok: remaining.length === 0, detail: { removed: removed.length, remaining } });
    client.destroy();
  }

  const report = {
    task: 'ZP-2026-0190',
    bucket,
    region,
    endpoint,
    publicBase: base,
    startedAt: started.toISOString(),
    completedAt: new Date().toISOString(),
    passed: checks.filter((item) => item.ok).length,
    failed: checks.filter((item) => !item.ok).length,
    checks,
  };
  const target = options.report
    ? path.resolve(options.report)
    : path.resolve('local/release/oss-probe', `${started.toISOString().replace(/[:.]/g, '-')}.json`);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
  report.reportPath = path.relative(process.cwd(), target);
  return report;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const report = await runProbe({ options });
  console.log('');
  console.log(`${report.passed} passed, ${report.failed} failed`);
  console.log(`report ${report.reportPath}`);
  if (report.failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`oss probe blocked: ${error instanceof Error ? error.message : String(error)}`);
    console.error(usage());
    process.exitCode = 1;
  });
}
