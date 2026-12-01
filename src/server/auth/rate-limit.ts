import "server-only";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";

/**
 * Fixed-window limiter stored in Postgres, so it works across serverless
 * instances without Redis. Atomic via a single upsert statement.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const rows = await db.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "resetAt")
    VALUES (${key}, 1, NOW() + make_interval(secs => ${windowSeconds}))
    ON CONFLICT ("key") DO UPDATE SET
      "count"   = CASE WHEN "RateLimit"."resetAt" <= NOW() THEN 1 ELSE "RateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= NOW() THEN NOW() + make_interval(secs => ${windowSeconds}) ELSE "RateLimit"."resetAt" END
    RETURNING "count", "resetAt"`;
  const row = rows[0]!;
  if (row.count > limit) {
    const retry = Math.max(1, Math.ceil((row.resetAt.getTime() - Date.now()) / 1000));
    throw new AppError(
      "RATE_LIMITED",
      "Too many attempts. Please wait and try again.",
      undefined,
      retry,
    );
  }
}

export async function clearRateLimit(key: string) {
  await db.rateLimit.deleteMany({ where: { key } });
}
