// Real S3 object storage (AWS SDK v3). Used to upload SSL certificate files and
// the Settings "Test S3 connection" button. Works with AWS or S3-compatible
// endpoints (MinIO, etc.) via the optional custom endpoint.
import { S3Client, PutObjectCommand, HeadBucketCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { Agent } from "node:https";
import { loadTrustedCA } from "@/lib/trusted-ca";
import type { S3Cfg } from "@/lib/config";

async function client(cfg: S3Cfg): Promise<S3Client> {
  const ca = await loadTrustedCA("s3");
  return new S3Client({
    region: cfg.region || "us-east-1",
    ...(ca ? { requestHandler: { httpsAgent: new Agent({ ca, rejectUnauthorized: true, keepAlive: true }) } } : {}),
    endpoint: cfg.endpoint || undefined,
    forcePathStyle: Boolean(cfg.endpoint), // needed for most S3-compatible endpoints
    credentials: cfg.accessKey ? { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey } : undefined,
  });
}

export async function s3Test(cfg: S3Cfg): Promise<{ ok: boolean; message: string }> {
  if (!cfg.bucket) return { ok: false, message: "Bucket name is required." };
  try {
    const c = await client(cfg);
    try { await c.send(new HeadBucketCommand({ Bucket: cfg.bucket }), { abortSignal: AbortSignal.timeout(15000) }); } finally { c.destroy(); }
    return { ok: true, message: `Bucket "${cfg.bucket}" reachable in ${cfg.region}.` };
  } catch (e) {
    return { ok: false, message: s3Err(e) };
  }
}

export async function s3Put(
  cfg: S3Cfg,
  key: string,
  body: Buffer,
  contentType: string,
): Promise<{ ok: boolean; message: string; key?: string }> {
  if (!cfg.bucket) return { ok: false, message: "S3 bucket is not configured." };
  try {
    const c = await client(cfg);
    try { await c.send(new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ...(cfg.kms ? { ServerSideEncryption: "aws:kms", SSEKMSKeyId: cfg.kms } : {}),
    }), { abortSignal: AbortSignal.timeout(30000) }); } finally { c.destroy(); }
    return { ok: true, message: "Uploaded.", key };
  } catch (e) {
    return { ok: false, message: s3Err(e) };
  }
}

function s3Err(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|getaddrinfo/i.test(m)) return `Cannot reach S3 endpoint: ${m}`;
  if (/403|AccessDenied|Forbidden/i.test(m)) return "Access denied — check access key / secret / bucket policy.";
  if (/404|NoSuchBucket|NotFound/i.test(m)) return "Bucket not found.";
  if (/credentials|InvalidAccessKeyId|SignatureDoesNotMatch/i.test(m)) return "Invalid S3 credentials.";
  return m;
}

// Only call with a server-authorized object key. Bound memory before reading.
export async function s3Get(cfg: S3Cfg, key: string, maxBytes = 10 * 1024 * 1024): Promise<Uint8Array> {
  const c = await client(cfg);
  try {
    const res = await c.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }), { abortSignal: AbortSignal.timeout(30000) });
    if (!res.Body || res.ContentLength === undefined || res.ContentLength > maxBytes) throw new Error("Missing or oversized object");
    const bytes = await res.Body.transformToByteArray();
    if (bytes.length > maxBytes) throw new Error("Oversized object");
    return bytes;
  } finally { c.destroy(); }
}
