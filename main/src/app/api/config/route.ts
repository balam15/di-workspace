import { NextResponse } from "next/server";
import { guard } from "@/lib/auth";
import { publicConfig, saveConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await guard();
  if (!g.ok) return g.res;
  const cfg = await publicConfig();
  if (g.user.role !== "Admin") { const s3 = cfg.s3 as Record<string, unknown>; return NextResponse.json({ days: cfg.days, early: cfg.early, s3: { enabled: s3.enabled, bucket: s3.bucket, region: s3.region } }); }
  return NextResponse.json(cfg);
}

export async function PUT(req: Request) {
  const g = await guard("Admin");
  if (!g.ok) return g.res;
  const body = (await req.json()) as Record<string, unknown>;
  return NextResponse.json(await saveConfig(body));
}
