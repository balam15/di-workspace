import { NextResponse } from "next/server";
import { guard } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseTrustedCA } from "@/lib/ca-pem";
import { isTrustScope } from "@/lib/ca-scope";
export const dynamic = "force-dynamic";
const fingerprintPattern = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
export async function GET() {
  const g = await guard("Admin"); if (!g.ok) return g.res;
  return NextResponse.json(await prisma.$queryRaw`SELECT fingerprint,name,subject,issuer,expires,actor,scope FROM public.workspace_trusted_ca ORDER BY name`);
}
export async function POST(req:Request) {
  const g = await guard("Admin"); if (!g.ok) return g.res;
  try {
    const b = await req.json(); const scope = b.scope ?? "ldap";
    if (!isTrustScope(scope)) return NextResponse.json({error:"Invalid trust scope"},{status:400});
    const c = parseTrustedCA(String(b.name||""),String(b.pem||""));
    const n = await prisma.$executeRaw`INSERT INTO public.workspace_trusted_ca(fingerprint,name,subject,issuer,expires,pem,actor,scope) VALUES(${c.fingerprint},${c.name},${c.subject},${c.issuer},${c.expires},${c.pem},${g.user.username},${scope}) ON CONFLICT(fingerprint) DO NOTHING`;
    if (!n) return NextResponse.json({error:"Certificate already imported; change its scope in the table."},{status:409});
    console.info(JSON.stringify({event:"tls-ca-import",actor:g.user.id,fingerprint:c.fingerprint,scope}));
    return NextResponse.json({ok:true});
  } catch(e) { return NextResponse.json({error:e instanceof Error?e.message:"Import failed"},{status:400}); }
}
export async function PATCH(req:Request) {
  const g = await guard("Admin"); if (!g.ok) return g.res;
  try {
    const {fingerprint,scope} = await req.json();
    if (typeof fingerprint !== "string" || !fingerprintPattern.test(fingerprint) || !isTrustScope(scope)) return NextResponse.json({error:"Invalid fingerprint or trust scope"},{status:400});
    const n = await prisma.$executeRaw`UPDATE public.workspace_trusted_ca SET scope=${scope},actor=${g.user.username} WHERE fingerprint=${fingerprint}`;
    if (!n) return NextResponse.json({error:"Certificate not found"},{status:404});
    console.info(JSON.stringify({event:"tls-ca-scope-update",actor:g.user.id,fingerprint,scope}));
    return NextResponse.json({ok:true});
  } catch { return NextResponse.json({error:"Unable to update certificate scope"},{status:400}); }
}
export async function DELETE(req:Request) {
  const g = await guard("Admin"); if (!g.ok) return g.res;
  const fingerprint = new URL(req.url).searchParams.get("fingerprint") || "";
  if (!fingerprintPattern.test(fingerprint)) return NextResponse.json({error:"Invalid fingerprint"},{status:400});
  await prisma.$executeRaw`DELETE FROM public.workspace_trusted_ca WHERE fingerprint=${fingerprint}`;
  console.info(JSON.stringify({event:"tls-ca-delete",actor:g.user.id,fingerprint}));
  return NextResponse.json({ok:true});
}
