import {
  AbortMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

/**
 * The narrow slice of the S3-compatible API the release path uses, behind a
 * small store object so that the publisher and its tests never talk to the SDK
 * directly. Only single-object operations are here on purpose: one `PutObject`
 * with a precondition is atomic, so an interrupted release leaves nothing
 * behind and needs no cleanup of half-written parts.
 */

export class OssError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = 'OssError';
    this.code = code;
    this.status = status;
  }
}

/** The SDK reports S3 errors by name plus the HTTP status in `$metadata`. */
function toOssError(error) {
  if (error instanceof OssError) return error;
  const status = error?.$metadata?.httpStatusCode ?? null;
  return new OssError(error?.name ?? 'oss-error', error instanceof Error ? error.message : String(error), status);
}

export function createOssClient({ endpoint, region, credentials }) {
  return new S3Client({
    endpoint,
    region,
    forcePathStyle: false,
    credentials,
    // The SDK's default CRC32 trailers use `aws-chunked` framing that
    // S3-compatible stores are not required to understand. Integrity is
    // proved by the SHA-256 readback instead.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
  });
}

export class OssStore {
  constructor(client, bucket) {
    if (!client) throw new OssError('oss-client-missing', 'the oss store needs an S3 client');
    if (typeof bucket !== 'string' || !bucket) throw new OssError('oss-client-missing', 'the oss store needs a bucket name');
    this.client = client;
    this.bucket = bucket;
  }

  async send(command) {
    try {
      return await this.client.send(command);
    } catch (error) {
      throw toOssError(error);
    }
  }

  /** Object metadata, or `null` when the key does not exist. */
  async head(key) {
    try {
      const response = await this.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return {
        etag: response.ETag,
        size: response.ContentLength,
        contentType: response.ContentType,
        cacheControl: response.CacheControl,
        contentDisposition: response.ContentDisposition,
      };
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /** The object body with its ETag, or `null` when the key does not exist. */
  async get(key) {
    try {
      const response = await this.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      const bytes = Buffer.from(await response.Body.transformToByteArray());
      return { etag: response.ETag, bytes, contentType: response.ContentType };
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Writes one object. `ifNoneMatch: '*'` makes it a conditional create and
   * `ifMatch` a compare-and-swaps against the ETag read earlier; the store
   * answers a lost race with status 412 and leaves the object alone.
   */
  async put(key, { body, contentType, contentDisposition, cacheControl, metadata, ifMatch = null, ifNoneMatch = null }) {
    const response = await this.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ...(contentDisposition ? { ContentDisposition: contentDisposition } : {}),
      ...(cacheControl ? { CacheControl: cacheControl } : {}),
      ...(metadata && Object.keys(metadata).length ? { Metadata: metadata } : {}),
      ...(ifMatch ? { IfMatch: ifMatch } : {}),
      ...(ifNoneMatch ? { IfNoneMatch: ifNoneMatch } : {}),
    }));
    return { etag: response.ETag ?? null };
  }

  /** In-progress multipart uploads under a prefix: nothing in this flow starts one, so any entry is debris. */
  async listMultipartUploads(prefix) {
    const response = await this.send(new ListMultipartUploadsCommand({ Bucket: this.bucket, Prefix: prefix }));
    return (response.Uploads ?? []).map((item) => ({ key: item.Key, uploadId: item.UploadId, initiatedAt: item.Initiated ?? null }));
  }

  async abortMultipartUpload(key, uploadId) {
    await this.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }));
  }
}

/**
 * A store bound to the plan's bucket, or `null` when the plan's credential
 * variables are not in the environment. A dry run needs no store at all.
 */
export function createOssStore({ source, env = process.env }) {
  const accessKeyId = env[source.oss.accessKeyIdEnv];
  const secretAccessKey = env[source.oss.secretAccessKeyEnv];
  if (!accessKeyId || !secretAccessKey) return null;
  return new OssStore(createOssClient({
    endpoint: source.oss.endpoint,
    region: source.oss.region,
    credentials: { accessKeyId, secretAccessKey },
  }), source.oss.bucket);
}
