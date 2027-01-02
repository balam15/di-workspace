import { ProjectError } from "@/lib/project-directory";
import { NextResponse } from "next/server";
import { guard } from "@/lib/auth";
import { isKind, list, create } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const g = await guard();
  if (!g.ok) return g.res;
  const { kind } = await ctx.params;
  if (!isKind(kind)) return NextResponse.json({ error: "Unknown dataset" }, { status: 404 });
  return NextResponse.json(await list(kind));
}

export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const g = await guard("Editor", "inventory");
  if (!g.ok) return g.res;
  const { kind } = await ctx.params;
  if (!isKind(kind)) return NextResponse.json({ error: "Unknown dataset" }, { status: 404 });
  const body = await req.json();
  try { const saved = await create(kind, body, g.user);
  return NextResponse.json(saved, { status: 201 }); } catch(e) { if(e instanceof ProjectError) return NextResponse.json({error:e.message},{status:400}); throw e; }
}
