import { canonicalProject, ProjectError } from "@/lib/project-directory";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { randomUUID } from "node:crypto";
import { validDiagram, snapshotDiagram } from "@/lib/diagram-storage";
import { guard } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await guard();
  if (!g.ok) return g.res;
  const diagrams = await prisma.diagram.findMany({ orderBy: { createdAt: "asc" } });
  return NextResponse.json(diagrams);
}

export async function POST(req: Request) {
  const g = await guard("Editor", "diagrams");
  if (!g.ok) return g.res;
  const b = await req.json();
  if (!validDiagram(b.xml)) return NextResponse.json({ error: "Invalid diagram XML or exceeds 5 MB" }, { status: 400 });
  let project: string;
  try { project=await canonicalProject(b.project); } catch(e) { if(e instanceof ProjectError) return NextResponse.json({error:e.message},{status:400}); throw e; }
  const id = randomUUID();
  let objectKey: string | null;
  try { objectKey = await snapshotDiagram(id, b.xml); } catch { return NextResponse.json({ error: "S3 diagram upload failed; no database record created." }, { status: 502 }); }
  const diagram = await prisma.diagram.create({
    data: {
      id,
      name: String(b.name || "Untitled"),
      filename: String(b.filename || "diagram.drawio"),
      app: String(b.app || "Unassigned"),
      project,
      platform: String(b.platform || ""),
      env: String(b.env || "ALL"),
      objectKey,
      xml: String(b.xml || ""),
    },
  });
  return NextResponse.json(diagram, { status: 201 });
}
