import { prisma } from "@/lib/prisma";
export class ProjectError extends Error {}
export async function canonicalProject(value: unknown): Promise<string> {
  if(value!=null&&typeof value!=="string")throw new ProjectError("Invalid project name.");
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.toLowerCase() === "unassigned") return "Unassigned";
  const rows = await prisma.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_projects WHERE lower(btrim(name))=lower(${name}) LIMIT 2`;
  if (rows.length !== 1) throw new ProjectError("Select an existing project from Projects master data.");
  return rows[0].name;
}
