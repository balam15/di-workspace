import { canonicalProject, ProjectError } from "@/lib/project-directory";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { validDiagram, snapshotDiagram } from "@/lib/diagram-storage";
import { guard } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard("Editor", "diagrams");
  if (!g.ok) return g.res;
  const { id } = await ctx.params;
  const b = await req.json();
  // Only update fields that were provided (the editor sends just { xml } on save).
  const current = await prisma.diagram.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ error: "Diagram not found." }, { status: 404 });
  if (b.updatedAt && b.updatedAt !== current.updatedAt.toISOString()) return NextResponse.json({ error: "Diagram changed on another session; reload before saving." }, { status: 409 });
  const data: Prisma.DiagramUpdateManyMutationInput = {};
  if (b.name !== undefined) data.name = String(b.name);
  if (b.app !== undefined) data.app = String(b.app || "Unassigned");
  if (b.project !== undefined) { try { data.project=await canonicalProject(b.project); } catch(e) { if(e instanceof ProjectError) return NextResponse.json({error:e.message},{status:400}); throw e; } }
  if (b.platform !== undefined) data.platform = String(b.platform || "");
  if (b.env !== undefined) data.env = String(b.env || "ALL");
  if (b.xml !== undefined) {
    if (!validDiagram(b.xml)) return NextResponse.json({ error: "Invalid diagram XML or exceeds 5 MB" }, { status: 400 });
    if (typeof b.updatedAt !== "string") return NextResponse.json({ error: "Diagram revision is required; reload." }, { status: 409 });
    if (b.xml !== current.xml) {
      try { data.objectKey = await snapshotDiagram(id, b.xml); } catch { return NextResponse.json({ error: "S3 diagram upload failed; previous revision retained." }, { status: 502 }); }
      data.xml = b.xml;
    }
  }
  if (Object.keys(data).length === 0) return NextResponse.json(current);
  data.updatedAt = new Date(Math.max(Date.now(), current.updatedAt.getTime() + 1));
  const result = await prisma.diagram.updateMany({ where: { id, updatedAt: current.updatedAt }, data });
  if (result.count !== 1) return NextResponse.json({ error: "Diagram changed on another session; reload." }, { status: 409 });
  return NextResponse.json(await prisma.diagram.findUnique({ where: { id } }));
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard("Editor", "diagrams");
  if (!g.ok) return g.res;
  const { id } = await ctx.params;
  await prisma.diagram.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
