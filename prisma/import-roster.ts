/**
 * Imports prisma/roster.json into the database. Idempotent: players and
 * coaches that already exist (same name, case-insensitive) are left alone,
 * so it is safe to run any number of times. Never deletes anything.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { type Gender, PrismaClient } from "@prisma/client";

type Roster = {
  coaches: { fullName: string; assignAllPlayers?: boolean }[];
  players: { fullName: string; jerseyNumber: number | null; gender: Gender | null }[];
};

export async function importRoster(db: PrismaClient) {
  const roster = JSON.parse(readFileSync(path.join(__dirname, "roster.json"), "utf8")) as Roster;
  const team =
    (await db.team.findFirst({ orderBy: { createdAt: "asc" } })) ??
    (await db.team.create({ data: { name: "JUMBISH", settings: { create: {} } } }));

  let added = 0;
  for (const p of roster.players) {
    const exists = await db.player.findFirst({
      where: { teamId: team.id, fullName: { equals: p.fullName, mode: "insensitive" } },
    });
    if (exists) continue;
    await db.player.create({
      data: {
        teamId: team.id,
        fullName: p.fullName,
        jerseyNumber: p.jerseyNumber,
        gender: p.gender,
        status: "ACTIVE",
      },
    });
    added++;
  }

  let coachesAdded = 0;
  for (const c of roster.coaches) {
    let coach = await db.coach.findFirst({
      where: { teamId: team.id, fullName: { equals: c.fullName, mode: "insensitive" } },
    });
    if (!coach) {
      coach = await db.coach.create({
        data: { teamId: team.id, fullName: c.fullName, responsibilities: [] },
      });
      coachesAdded++;
    }
    if (c.assignAllPlayers) {
      const names = roster.players.map((p) => p.fullName);
      const ids = await db.player.findMany({
        where: { teamId: team.id, fullName: { in: names } },
        select: { id: true },
      });
      await db.coach.update({ where: { id: coach.id }, data: { players: { connect: ids } } });
    }
  }
  console.log(
    `Roster: ${added} player(s) and ${coachesAdded} coach(es) added; existing ones kept.`,
  );
}

if (require.main === module) {
  const db = new PrismaClient();
  importRoster(db)
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
}
