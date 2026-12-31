import type { Prisma } from '@prisma/client';
export type AuditActor = { id: string; username: string };
// Local to the current transaction; never leaks to a pooled connection.
export async function setInventoryAuditActor(tx: Prisma.TransactionClient, actor: AuditActor) {
  await tx.$queryRaw`SELECT set_config('di.audit_actor_id',${actor.id},true) AS actor_id,set_config('di.audit_actor',${actor.username},true) AS actor_name`;
}
