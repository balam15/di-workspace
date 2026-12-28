import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { guard } from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";

export const dynamic = "force-dynamic";

const SELECT = { id: true, username: true, name: true, email: true, role: true, status: true, source: true, lastLogin: true } as const;

export async function GET() {
  const g = await guard("Admin");
  if (!g.ok) return g.res;
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: SELECT });
  return NextResponse.json(users);
}

export async function POST(req: Request) {
  const g = await guard("Admin");
  if (!g.ok) return g.res;
  const b = await req.json();
  const username = String(b.username || "").trim();
  if (!username) return NextResponse.json({ error: "Username is required." }, { status: 400 });

  const dup = await prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } } });
  if (dup) return NextResponse.json({ error: "Username already exists." }, { status: 409 });

  if (!['Viewer', 'Editor', 'Admin'].includes(b.role || 'Viewer') || !['Active','Inactive'].includes(b.status || 'Active')) return NextResponse.json({ error: "Invalid role or status." }, { status: 400 });
  const source = b.source === "ldap" ? "ldap" : "local";
  const password = String(b.password || "");
  if (source === "local" && password.length < 14) {
    return NextResponse.json({ error: "Local password must be at least 14 characters." }, { status: 400 });
  }

  const user = await prisma.user.create({
    data: {
      id: b.id && String(b.id).length ? String(b.id) : `user-${crypto.randomUUID()}`,
      username,
      name: String(b.name || username),
      email: String(b.email || ""),
      role: String(b.role || "Viewer"),
      status: String(b.status || "Active"),
      source,
      passwordHash: source === "local" ? hashPassword(password) : null,
    },
    select: SELECT,
  });
  return NextResponse.json(user, { status: 201 });
}
