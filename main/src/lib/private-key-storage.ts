// Server-only: authenticated binary encryption before writing private keys to S3.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export const PRIVATE_KEY_ENCRYPTION = "app-aes-256-gcm-v1";
const MAGIC = Buffer.from("DIKEYV1\0", "ascii");
const IV_SIZE = 12;
const TAG_SIZE = 16;
export const PRIVATE_KEY_OVERHEAD = MAGIC.length + IV_SIZE + TAG_SIZE;

function encryptionKey(secret: string): Buffer {
  // Existing deployment requires 64-128 random hex chars in APP_SECRET.
  if (!/^(?:[a-f\d]{2}){32,64}$/i.test(secret)) throw new Error("Private key encryption requires a valid shared APP_SECRET");
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "hex"), "di-workspace-private-key-v1", "s3-ssl-key-encryption", 32));
}
function aad(bucket: string, objectKey: string): Buffer {
  return Buffer.from(JSON.stringify([PRIVATE_KEY_ENCRYPTION, bucket, objectKey]), "utf8");
}
export function encryptPrivateKey(plain: Buffer, bucket: string, objectKey: string, secret = process.env.APP_SECRET || ""): Buffer {
  const iv = randomBytes(IV_SIZE);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  cipher.setAAD(aad(bucket, objectKey));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted]);
}
export function decryptPrivateKey(payload: Uint8Array, bucket: string, objectKey: string, secret = process.env.APP_SECRET || ""): Buffer {
  const bytes = Buffer.from(payload);
  if (bytes.length <= PRIVATE_KEY_OVERHEAD || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Invalid private key envelope");
  const iv = bytes.subarray(MAGIC.length, MAGIC.length + IV_SIZE);
  const tag = bytes.subarray(MAGIC.length + IV_SIZE, PRIVATE_KEY_OVERHEAD);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), iv);
  decipher.setAAD(aad(bucket, objectKey));
  decipher.setAuthTag(tag);
  // Do not return any plaintext until the authentication tag has been verified.
  return Buffer.concat([decipher.update(bytes.subarray(PRIVATE_KEY_OVERHEAD)), decipher.final()]);
}
