import { setInventoryAuditActor } from "@/lib/inventory-audit";
import { NextResponse } from "next/server";
import { certificateInfo } from "@/lib/certificate-inventory";
import { validateSSLFile } from "@/lib/ssl-file";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { guard } from "@/lib/auth";
import { loadConfig } from "@/lib/config";
import { s3Put } from "@/lib/s3";
import { encryptPrivateKey, PRIVATE_KEY_ENCRYPTION } from "@/lib/private-key-storage";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const g = await guard("Editor", "inventory");
  if (!g.ok) return g.res;

  const cfg = await loadConfig();
  if (!cfg.s3.enabled || !cfg.s3.bucket) {
    return NextResponse.json({ ok: false, message: "S3 is not enabled/configured in Settings." }, { status: 400 });
  }

  const form = await req.formData();
  const file = form.get("file");
  const scope = String(form.get("scope") || "files"); // e.g. ssl/cert
  const recordId = String(form.get("recordId") || "record");
  const allowed: Record<string, RegExp> = { "ssl/cert": /\.(crt|cer|cert|pem)$/i, "ssl/key": /\.(key|pem)$/i, "ssl/csr": /\.(csr|pem)$/i };
  if (!Object.hasOwn(allowed, scope) || !/^[a-zA-Z0-9_-]{1,160}$/.test(recordId)) return NextResponse.json({ error: "Invalid scope or record ID" }, { status: 400 });
  if (scope === "ssl/key" && g.user.role !== "Admin") return NextResponse.json({ error: "Only Admin may upload private keys" }, { status: 403 });
  if (!await prisma.ssl.findUnique({ where: { id: recordId }, select: { id: true } })) return NextResponse.json({ error: "SSL record not found" }, { status: 404 });
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, message: "No file provided." }, { status: 400 });
  }
  if (!allowed[scope].test(file.name) || file.size === 0) return NextResponse.json({ error: "Invalid file type or empty file" }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ ok: false, message: "File exceeds 10 MB limit." }, { status: 400 });
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = [cfg.s3.prefix || "di-inventory", scope, recordId, `${randomUUID()}-${safeName}${scope === "ssl/key" ? ".enc" : ""}`].join("/");
  const buf = Buffer.from(await file.arrayBuffer());
  try { validateSSLFile(scope,buf); } catch { return NextResponse.json({error:"Invalid certificate, PEM private key or PEM CSR for the selected slot."},{status:400}); }
  let info: Awaited<ReturnType<typeof certificateInfo>> | null = null;
  if (scope === "ssl/cert") {
    try { info = await certificateInfo(buf); }
    catch (e) { return NextResponse.json({error:e instanceof Error ? e.message : "Certificate inspection failed"},{status:400}); }
  }
  let payload: Buffer = buf;
  if (scope === "ssl/key") {
    try { payload = encryptPrivateKey(buf, cfg.s3.bucket, key); }
    catch { return NextResponse.json({ error: "Private key encryption unavailable — check the shared APP_SECRET configuration." }, { status: 503 }); }
    finally { buf.fill(0); }
  }
  const result = await s3Put(cfg.s3, key, payload, "application/octet-stream");
  if (!result.ok) return NextResponse.json(result, { status: 502 });

  const metadata = { bucket: cfg.s3.bucket, name: file.name, size: file.size, objectKey: key, status: "Uploaded to S3", ...(scope === "ssl/key" ? { encryption: PRIVATE_KEY_ENCRYPTION } : {}) };
  const field = scope.replace("ssl/", "file_");
  const statusField = scope.replace("ssl/", "");
  const derived = info ? { certificateInfo:info, cn:info.cn, expiry:info.expiry, type:info.type } : {};
  const detectedEndpoint = info?.detectedEndpoint ?? "";
  const rows = await prisma.$transaction(async tx => { await setInventoryAuditActor(tx,g.user); return tx.$queryRaw<Array<{ data: unknown }>>`
    UPDATE public.ssl_certs
    SET data = jsonb_set(data, ARRAY[${field}]::text[], ${JSON.stringify(metadata)}::jsonb, true) || jsonb_build_object(${statusField}::text, 'Stored') || ${JSON.stringify(derived)}::jsonb ||
        CASE WHEN ${Boolean(info)} AND (COALESCE(btrim(data->>'dns'),'')='' OR data->>'dns'=data->'certificateInfo'->>'detectedEndpoint') THEN jsonb_build_object('dns',${detectedEndpoint}::text) ELSE '{}'::jsonb END,
        expiry=CASE WHEN ${Boolean(info)} THEN ${info?.expiry ?? null}::text ELSE expiry END,
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE id = ${recordId} RETURNING data
  `; });
  if (rows.length !== 1) return NextResponse.json({ error: "SSL record removed; uploaded object retained for review." }, { status: 409 });
  console.info(JSON.stringify({ event: "ssl-upload", actor: g.user.id, recordId, scope, objectKey: key }));
  return NextResponse.json({
    record: rows[0].data,
    ok: true,
    objectKey: key,
    name: file.name,
    size: file.size,
    bucket: cfg.s3.bucket,
    status: "Uploaded to S3",
  });
}
