import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { guard } from "@/lib/auth";
import { canonicalProject,ProjectError } from "@/lib/project-directory";

export const dynamic = "force-dynamic";

function cleanUrl(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}
function cleanLogo(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (/^data:image\//i.test(s) || /^https?:\/\//i.test(s)) return s.slice(0, 1_500_000);
  return "";
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard("Editor", "tools");
  if (!g.ok) return g.res;
  const { id } = await ctx.params;
  const b = await req.json();
  const data: Record<string, string | number | null> = {};
  if(b.project!==undefined){try{const name=await canonicalProject(b.project);data.project=name==="Unassigned"?null:name;}catch(e){if(e instanceof ProjectError)return NextResponse.json({error:e.message},{status:400});throw e;}}
  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name) return NextResponse.json({ error: "Name is required." }, { status: 400 });
    data.name = name;
  }
  if (b.url !== undefined) {
    const url = cleanUrl(b.url);
    if (!url) return NextResponse.json({ error: "A valid link is required." }, { status: 400 });
    data.url = url;
  }
  if (b.category !== undefined) data.category = String(b.category).trim();
  if (b.logo !== undefined) data.logo = cleanLogo(b.logo);
  if (b.sort !== undefined && Number.isFinite(Number(b.sort))) data.sort = Number(b.sort);
  const tool = await prisma.tool.update({ where: { id }, data });
  return NextResponse.json(tool);
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard("Editor", "tools");
  if (!g.ok) return g.res;
  const { id } = await ctx.params;
  await prisma.tool.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
