import { Prisma, type AuditEvent } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { activityAreas, type StaffActivityQuery } from "../validators/staffActivity.validator";

const pageSize = 30;
type ActivityRow = Pick<
  AuditEvent,
  "id" | "createdAt" | "action" | "actorId" | "entityType" | "entityId"
> & { itemCount: number | null; adjustment: { reason: string; from: string; to: string } | null };

// The database stores UTC timestamps without a timezone. Resolve both local
// midnights independently so the final day works across changes of UTC offset.
export async function staffActivity(query: StaffActivityQuery) {
  const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (query.actorId === "unattributed") conditions.push(Prisma.sql`e."actorId" IS NULL`);
  else if (query.actorId) conditions.push(Prisma.sql`e."actorId" = ${query.actorId}`);
  if (query.area) conditions.push(Prisma.sql`e."entityType" = ${query.area}`);
  if (query.start)
    conditions.push(Prisma.sql`
    e."createdAt" >= ((${query.start}::date::timestamp AT TIME ZONE ${env.SHOP_TIME_ZONE}) AT TIME ZONE 'UTC')
  `);
  if (query.end)
    conditions.push(Prisma.sql`
    e."createdAt" < (((${query.end}::date + 1)::timestamp AT TIME ZONE ${env.SHOP_TIME_ZONE}) AT TIME ZONE 'UTC')
  `);
  if (query.cursor)
    conditions.push(Prisma.sql`
    (e."createdAt", e.id) < (SELECT "createdAt", id FROM "AuditEvent" WHERE id = ${query.cursor}::uuid)
  `);

  // Only expose the approved count and discount fields to this admin-only timeline.
  const [accounts, rows] = await Promise.all([
    prisma.user.findMany({
      select: { id: true, name: true, role: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.$queryRaw<ActivityRow[]>(Prisma.sql`
      SELECT e.id, e."createdAt", e.action, e."actorId", e."entityType", e."entityId",
        CASE WHEN e."entityType" = 'CatalogBulk' AND jsonb_typeof(e.details->'ids')='array'
          THEN jsonb_array_length(e.details->'ids')
        END AS "itemCount",
        CASE WHEN e."entityType" = 'Order' AND e.action IN ('DISCOUNT_APPLIED', 'DISCOUNT_REMOVED')
          THEN json_build_object('reason', e.details->>'reason', 'from', e.details->>'from', 'to', e.details->>'to')
        END AS adjustment
      FROM "AuditEvent" e
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY e."createdAt" DESC, e.id DESC LIMIT ${pageSize + 1}
    `),
  ]);
  const events = rows.slice(0, pageSize);
  return {
    accounts,
    areas: activityAreas,
    timeZone: env.SHOP_TIME_ZONE,
    events,
    nextCursor: rows.length > pageSize ? events[pageSize - 1]!.id : null,
  };
}
