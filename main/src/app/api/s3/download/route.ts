import { NextResponse } from "next/server";
import { guard } from "@/lib/auth";
import { loadConfig } from "@/lib/config";
import { prisma } from "@/lib/prisma";
import { s3Get } from "@/lib/s3";
import { decryptPrivateKey, PRIVATE_KEY_ENCRYPTION, PRIVATE_KEY_OVERHEAD } from "@/lib/private-key-storage";
import { validateSSLFile } from "@/lib/ssl-file";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const g = await guard();
  if (!g.ok) return g.res;
  const query = new URL(req.url).searchParams;
  const id = query.get("id") || "";
  const scope = query.get("scope") || "";
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id) || !["cert", "key", "csr"].includes(scope)) return NextResponse.json({ error: "Invalid file reference" }, { status: 400 });
  if (scope === "key" && g.user.role !== "Admin") return NextResponse.json({ error: "Only Admin may download private keys" }, { status: 403 });
  const row = await prisma.ssl.findUnique({ where: { id }, select: { data: true } });
  const data = row?.data as Record<string, unknown> | null;
  const file = data?.["file_" + scope] as { objectKey?: string; name?: string; status?: string; bucket?: string; encryption?: string } | undefined;
  const { s3 } = await loadConfig();
  if (!s3.enabled || !s3.bucket || !file?.objectKey || file.status !== "Uploaded to S3" || (file.bucket && file.bucket !== s3.bucket)) return NextResponse.json({ error: "Stored file is unavailable" }, { status: 404 });
  const prefix = [s3.prefix || "di-inventory", "ssl/" + scope, id].join("/") + "/";
  if (!file.objectKey.startsWith(prefix) || file.objectKey.slice(prefix.length).includes("/")) return NextResponse.json({ error: "Invalid stored file reference" }, { status: 403 });
  try {
    let bytes = await s3Get(s3, file.objectKey, 10 * 1024 * 1024 + (scope === "key" ? PRIVATE_KEY_OVERHEAD : 0));
    if (scope === "key") {
      if (file.encryption === PRIVATE_KEY_ENCRYPTION) {
        bytes = decryptPrivateKey(bytes, s3.bucket, file.objectKey);
      } else if (file.encryption || file.objectKey.endsWith(".enc")) {
        throw new Error("Unknown or missing private key encryption metadata");
      }
      // Legacy RC2 keys were uploaded using SSE-KMS. Preserve their downloads,
      // but never serve invalid key data or an unauthenticated new envelope.
      validateSSLFile("ssl/key", Buffer.from(bytes));
    }
    const filename = (file.name || "download").replace(/[^a-zA-Z0-9._-]/g, "_");
    console.info(JSON.stringify({ event: "ssl-download", actor: g.user.id, recordId: id, scope }));
    return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch { return NextResponse.json({ error: scope === "key" ? "Could not retrieve or decrypt private key. Check storage and shared APP_SECRET." : "Could not retrieve file from S3" }, { status: 502 }); }
}
