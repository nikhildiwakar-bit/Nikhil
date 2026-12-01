import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";

export async function audit(
  actorId: string | null,
  action: string,
  entity: string,
  entityId?: string | null,
  meta?: Prisma.InputJsonValue,
) {
  await db.auditLog
    .create({ data: { actorId, action, entity, entityId: entityId ?? null, meta } })
    .catch((e) => console.error("[audit]", e));
}
