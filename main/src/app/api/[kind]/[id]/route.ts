import { ProjectError } from "@/lib/project-directory";
import { NextResponse } from "next/server";
import { guard } from "@/lib/auth";
import { isKind, update, remove } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const g = await guard("Editor", "inventory");
  if (!g.ok) return g.res;
  const { kind, id } = await ctx.params;
  if (!isKind(kind)) return NextResponse.json({ error: "Unknown dataset" }, { status: 404 });
  const body = await req.json();
  try { const saved = await update(kind, id, body, g.user);
  return NextResponse.json(saved); } catch(e) { if(e instanceof ProjectError) return NextResponse.json({error:e.message},{status:400}); throw e; }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const g = await guard("Editor", "inventory");
  if (!g.ok) return g.res;
  const { kind, id } = await ctx.params;
  if (!isKind(kind)) return NextResponse.json({ error: "Unknown dataset" }, { status: 404 });
  await remove(kind, id, g.user);
  return NextResponse.json({ ok: true });
}
