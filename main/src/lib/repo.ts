import { allocateContainerNetworks, containerRuntime } from "@/lib/container-network";
import { canonicalProject, ProjectError } from "@/lib/project-directory";
import { setInventoryAuditActor, type AuditActor } from "@/lib/inventory-audit";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export type Rec = Record<string, unknown> & { id?: string };
export type Kind = "servers" | "licenses" | "ssl" | "proxy";

export const KINDS: Kind[] = ["servers", "licenses", "ssl", "proxy"];

function s(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const t = String(v);
  return t.length ? t : null;
}

/** Compatibility for older clients until the JSON migration has completed. */
function mergeLegacyPlatform(data: Rec): Rec {
  const product=String(data.appPlatform ?? "").trim();
  const platform=String(data.platform ?? "").trim();
  if(product && !/^(?:unknown|tbc|n\/a|-)$/i.test(product) && !platform.split("|").some(part=>part.trim().toLowerCase()===product.toLowerCase())) {
    data.platform=[product,platform].filter(Boolean).join(" | ");
  }
  delete data.appPlatform;
  return data;
}

/** Columns we promote out of the JSON blob for each kind (for indexing/clarity). */
function promoted(kind: Kind, r: Rec): Record<string, string | null> {
  switch (kind) {
    case "servers":
      return { app: s(r.app), host: s(r.host), env: s(r.env), platform: s(r.platform), status: s(r.status), project: s(r.project) ?? "Unassigned", source: s(r.source) };
    case "licenses":
      return { app: s(r.app), env: s(r.env), status: null, expiry: s(r.expiry), project: s(r.project) ?? "Unassigned", source: s(r.source) };
    case "ssl":
      return { app: s(r.app), env: s(r.env), enabled: s(r.enabled), expiry: s(r.expiry), project: s(r.project) ?? "Unassigned" };
    case "proxy":
      return { name: s(r.name), env: s(r.env), app: s(r.app), status: s(r.status), project: s(r.project) ?? "Unassigned" };
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function delegate(kind: Kind, db: Prisma.TransactionClient = prisma): any {
  return { servers: db.server, licenses: db.license, ssl: db.ssl, proxy: db.proxy }[kind];
}

export function isKind(x: string): x is Kind {
  return (KINDS as string[]).includes(x);
}

export async function list(kind: Kind): Promise<Rec[]> {
  const rows = await delegate(kind).findMany({ orderBy: { id: "asc" } });
  return rows.map((row: { data: Rec }) => kind === "servers" ? mergeLegacyPlatform({...row.data}) : row.data);
}

export async function create(kind: Kind, rec: Rec, actor: AuditActor): Promise<Rec> {
  const prefix = kind === "ssl" ? "ssl" : kind === "servers" ? "server" : kind === "licenses" ? "license" : "proxy";
  const id = rec.id && String(rec.id).length ? String(rec.id) : `${prefix}-${crypto.randomUUID()}`;
  const data = { ...rec, id, project: await canonicalProject(rec.project) } as Rec;
  if (kind === "ssl") for (const f of ["file_cert", "file_key", "file_csr", "certificateInfo"]) delete data[f];
  if (kind === "servers") mergeLegacyPlatform(data);
  if (kind === "servers") return prisma.$transaction(async tx => {
    await setInventoryAuditActor(tx,actor);
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-inventory-network-allocation',0))`;
    const rows = await tx.server.findMany({select:{data:true}});
    delete data.networkAuto;
    let record: Rec;
    try {record=allocateContainerNetworks(data,rows.map(r=>r.data as Rec)) as Rec;} catch(e){throw new ProjectError((e as Error).message);}
    await tx.server.create({data:{id,...promoted("servers",record),data:record as Prisma.InputJsonValue}});
    return record;
  });
  return prisma.$transaction(async tx => { await setInventoryAuditActor(tx,actor); await delegate(kind,tx).create({ data: { id, ...promoted(kind, data), data: data as Prisma.InputJsonValue } }); return data; });
}

export async function update(kind: Kind, id: string, rec: Rec, actor: AuditActor): Promise<Rec> {
  const data = { ...rec, id, project: await canonicalProject(rec.project) } as Rec;
  if (kind === "ssl") {
    for (const f of ["file_cert", "file_key", "file_csr", "certificateInfo"]) delete data[f];
    // Merge only allowed metadata from the stored row, atomically with inventory edit.
    const cols = promoted(kind, data);
    return prisma.$transaction(async tx => {
    await setInventoryAuditActor(tx,actor);
    const rows = await tx.$queryRaw<Array<{ data: Rec }>>`
      UPDATE public.ssl_certs SET data = ${JSON.stringify(data)}::jsonb ||
        (SELECT COALESCE(jsonb_object_agg(k,v), '{}'::jsonb) FROM jsonb_each(public.ssl_certs.data) AS x(k,v) WHERE k IN ('file_cert','file_key','file_csr','certificateInfo')) ||
        CASE WHEN jsonb_typeof(public.ssl_certs.data->'certificateInfo')='object' THEN jsonb_build_object('cn',public.ssl_certs.data->'certificateInfo'->'cn','type',public.ssl_certs.data->'certificateInfo'->'type','expiry',public.ssl_certs.data->'certificateInfo'->'expiry') ELSE '{}'::jsonb END ||
        (SELECT COALESCE(jsonb_object_agg(slot,'Stored'::text), '{}'::jsonb) FROM unnest(ARRAY['cert','key','csr']) AS slots(slot) WHERE public.ssl_certs.data->('file_'||slot)->>'status'='Uploaded to S3'),
        app=${cols.app}, env=${cols.env}, enabled=${cols.enabled}, expiry=COALESCE(public.ssl_certs.data->'certificateInfo'->>'expiry',${cols.expiry}), project=${cols.project}, "updatedAt"=CURRENT_TIMESTAMP
      WHERE id=${id} RETURNING data
    `;
    if (!rows.length) throw new Error("SSL record not found");
    return rows[0].data;
    });
  }
  if (kind === "servers") mergeLegacyPlatform(data);
  if (kind === "servers") return prisma.$transaction(async tx => {
    await setInventoryAuditActor(tx,actor);
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-inventory-network-allocation',0))`;
    const current=await tx.server.findUnique({where:{id},select:{data:true}});
    if(!current)throw new ProjectError("Server record no longer exists.");
    const previous=current.data as Rec, fillMissing=data.networkAuto==="yes" || containerRuntime(previous.platform)!==containerRuntime(data.platform);
    delete data.networkAuto;
    const rows=await tx.server.findMany({select:{data:true}});
    let record:Rec;
    try {record=allocateContainerNetworks(data,rows.map(r=>r.data as Rec),previous,fillMissing) as Rec;} catch(e){throw new ProjectError((e as Error).message);}
    await tx.server.update({where:{id},data:{...promoted("servers",record),data:record as Prisma.InputJsonValue}});
    return record;
  });
  return prisma.$transaction(async tx => { await setInventoryAuditActor(tx,actor); await delegate(kind,tx).update({ where: { id }, data: { ...promoted(kind, data), data: data as Prisma.InputJsonValue } }); return data; });
}

export async function remove(kind: Kind, id: string, actor: AuditActor): Promise<void> {
  await prisma.$transaction(async tx => { await setInventoryAuditActor(tx,actor); await delegate(kind,tx).delete({ where: { id } }); });
}
