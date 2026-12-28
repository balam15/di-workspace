import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { encryptPrivateKey, decryptPrivateKey, PRIVATE_KEY_OVERHEAD } from "../src/lib/private-key-storage.ts";
import { sslStorageState } from "../src/lib/ssl-storage-state.ts";
const secret = randomBytes(32).toString("hex");
const bucket = "test-private-bucket", path = "ssl/key/record/key.enc";
const pem = Buffer.from(generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }));
const text = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("private key encrypted before S3, recover exact original using same shared secret", () => {
  const encrypted = encryptPrivateKey(pem,bucket,path,secret);
  assert.equal(encrypted.length,pem.length+PRIVATE_KEY_OVERHEAD);
  assert.equal(encrypted.includes(Buffer.from("BEGIN PRIVATE KEY")),false);
  assert.deepEqual(decryptPrivateKey(encrypted,bucket,path,secret),pem);
  assert.notDeepEqual(encrypted,encryptPrivateKey(pem,bucket,path,secret));
});
test("authentication rejects wrong key, wrong object, wrong bucket and tampering", () => {
  const encrypted=encryptPrivateKey(pem,bucket,path,secret);
  assert.throws(()=>decryptPrivateKey(encrypted,bucket,path,randomBytes(32).toString("hex")));
  assert.throws(()=>decryptPrivateKey(encrypted,bucket,path+"2",secret));
  assert.throws(()=>decryptPrivateKey(encrypted,bucket+"2",path,secret));
  for(const index of [0,8,20,encrypted.length-1]) {const bad=Buffer.from(encrypted);bad[index]^=1;assert.throws(()=>decryptPrivateKey(bad,bucket,path,secret));}
  assert.throws(()=>decryptPrivateKey(pem,bucket,path,secret));
  assert.throws(()=>encryptPrivateKey(pem,bucket,path,""));
  assert.throws(()=>encryptPrivateKey(pem,bucket,path,"weak"));
});
test("stored status is confirmed only by upload metadata",()=>{
  assert.equal(sslStorageState({file_cert:{status:"Uploaded to S3",objectKey:"test"}},"cert"),"Stored");
  assert.equal(sslStorageState({file_csr:{status:"Uploaded to S3",objectKey:"test"}},"csr"),"Stored");
  assert.equal(sslStorageState({file_key:{status:"Uploaded to S3",objectKey:"test",encryption:"app-aes-256-gcm-v1"}},"key"),"Stored");
  assert.equal(sslStorageState({file_cert:{status:"Uploaded to S3"}},"cert"),"Unverified");
  assert.equal(sslStorageState({cert:"Stored"},"cert"),"Stored (manual)");
  assert.equal(sslStorageState({},"key"),"Unverified");
});
test("API and UI enforce Admin-only keys without requiring KMS",()=>{
  const upload=text("src/app/api/s3/upload/route.ts"), download=text("src/app/api/s3/download/route.ts"), ui=text("src/components/AppShell.tsx");
  assert.match(upload,/scope === "ssl\/key" && g.user.role !== "Admin"/);
  assert.match(upload,/encryptPrivateKey\(buf, cfg.s3.bucket, key\)/);
  assert.match(upload,/s3Put\(cfg.s3, key, payload,/);
  assert.match(upload,/encryption: PRIVATE_KEY_ENCRYPTION/);
  assert.match(download,/scope === "key" && g.user.role !== "Admin"/);
  assert.match(download,/decryptPrivateKey\(bytes, s3.bucket, file.objectKey\)/);
  assert.match(download,/file.objectKey.endsWith\(".enc"\)/);
  assert.match(ui,/key==="key"&&!isAdmin/);
  assert.doesNotMatch(ui,/S3 KMS required|!config.s3.kms/);
  assert.match(text("src/components/common.tsx"),/sslStorageState\(r, colKey\)/);
});
