/**
 * SEED: creates the team and a first Super Admin (if none exists).
 * With SEED_DEMO=true (used by the integration tests) it also creates
 * fictional demo data. The real roster is entered through the app.
 * Refuses to run in production unless ALLOW_PRODUCTION_SEED=true, and in
 * that case only creates the Super Admin (no demo data).
 */
import { PrismaClient, type AttendanceStatus } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { importRoster } from "./import-roster";

const db = new PrismaClient();
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;
const isProd = process.env.NODE_ENV === "production";

const day = 24 * 60 * 60 * 1000;
const at = (offsetDays: number, hour: number, min = 0) => {
  const d = new Date(Date.now() + offsetDays * day);
  d.setUTCHours(hour, min, 0, 0);
  return d;
};

async function main() {
  if (isProd && process.env.ALLOW_PRODUCTION_SEED !== "true") {
    throw new Error(
      "Refusing to seed in production. Set ALLOW_PRODUCTION_SEED=true to create only the Super Admin.",
    );
  }
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@jumbish.local").toLowerCase();
  const adminPassword =
    process.env.SEED_ADMIN_PASSWORD ?? (isProd ? undefined : "Jumbish-dev-2026");
  if (!adminPassword) throw new Error("SEED_ADMIN_PASSWORD is required in production");

  const team = await db.team.upsert({
    where: { name: "JUMBISH" },
    create: { name: "JUMBISH", settings: { create: {} } },
    update: {},
  });
  const existingAdmin = await db.user.findFirst({
    where: { teamId: team.id, role: "SUPER_ADMIN" },
  });
  if (existingAdmin) {
    console.log(`Super Admin already exists (${existingAdmin.email}); not creating another.`);
  } else {
    await db.user.create({
      data: {
        teamId: team.id,
        email: adminEmail,
        name: "Super Admin",
        role: "SUPER_ADMIN",
        passwordHash: await hash(adminPassword, ARGON),
      },
    });
    console.log(`Super Admin created: ${adminEmail}`);
  }
  // The real team roster (prisma/roster.json). Skipped when seeding fictional demo data.
  if (process.env.SEED_DEMO !== "true" && process.env.SEED_ROSTER !== "false")
    await importRoster(db);
  // Demo data is for automated tests and local experiments only.
  if (isProd || process.env.SEED_DEMO !== "true") return;

  if (await db.player.count({ where: { teamId: team.id } })) {
    console.log("Demo data already present, skipping.");
    return;
  }

  const demoPassword = await hash("Jumbish-dev-2026", ARGON);
  const mkUser = (email: string, name: string, role: "TEAM_ADMIN" | "COACH" | "PLAYER") =>
    db.user.create({ data: { teamId: team.id, email, name, role, passwordHash: demoPassword } });

  await mkUser("teamadmin@jumbish.local", "Demo Team Admin", "TEAM_ADMIN");
  const coachUserA = await mkUser("coach@jumbish.local", "Demo Coach A", "COACH");
  const coachUserB = await mkUser("coach2@jumbish.local", "Demo Coach B", "COACH");
  const coachA = await db.coach.create({
    data: {
      teamId: team.id,
      userId: coachUserA.id,
      fullName: "Demo Coach A",
      responsibilities: ["Offense", "Handlers"],
      bio: "Demo coach profile.",
    },
  });
  const coachB = await db.coach.create({
    data: {
      teamId: team.id,
      userId: coachUserB.id,
      fullName: "Demo Coach B",
      responsibilities: ["Defense", "Fitness"],
    },
  });

  const positions = ["HANDLER", "CUTTER", "HYBRID"] as const;
  const players = [];
  for (let i = 1; i <= 14; i++) {
    const withAccount = i === 1;
    const user = withAccount
      ? await mkUser("player@jumbish.local", "Demo Player 1", "PLAYER")
      : null;
    players.push(
      await db.player.create({
        data: {
          teamId: team.id,
          userId: user?.id,
          fullName: `Demo Player ${i}`,
          jerseyNumber: i * 3,
          position: positions[i % 3],
          email: user ? user.email : null,
          joinedAt: new Date(Date.UTC(2024, i % 12, 1)),
          status: i === 13 ? "INJURED" : i === 14 ? "INACTIVE" : "ACTIVE",
          coaches: { connect: [{ id: i <= 7 ? coachA.id : coachB.id }] },
        },
      }),
    );
  }

  // Training: 3 past (with attendance) and 3 upcoming.
  const statuses: AttendanceStatus[] = [
    "PRESENT",
    "PRESENT",
    "PRESENT",
    "LATE",
    "ABSENT",
    "EXCUSED",
  ];
  for (let w = -3; w <= 3; w++) {
    if (w === 0) continue;
    const t = await db.trainingSession.create({
      data: {
        teamId: team.id,
        coachId: w % 2 ? coachA.id : coachB.id,
        title: w % 2 ? "Handler drills & scrimmage" : "Defense & conditioning",
        startsAt: at(w * 7 + 1, 12, 30),
        endsAt: at(w * 7 + 1, 14, 30),
        location: "Demo Ground",
      },
    });
    if (w < 0) {
      await db.attendance.createMany({
        data: players.slice(0, 13).map((p, i) => ({
          trainingId: t.id,
          playerId: p.id,
          status: statuses[(i + w + 6) % statuses.length]!,
          markedById: coachUserA.id,
        })),
      });
    }
  }

  const tournament = await db.tournament.create({
    data: {
      teamId: team.id,
      name: "Demo Open 2026",
      organizer: "Demo Organiser",
      location: "Demo City",
      startDate: at(-20, 0),
      endDate: at(-19, 0),
      entrants: {
        create: [
          { name: "JUMBISH", isOwnTeam: true, pool: "A" },
          { name: "Demo Discs", pool: "A" },
          { name: "Sample Spinners", pool: "A" },
          { name: "Test Flyers", pool: "B" },
        ],
      },
    },
  });
  const results: [string, number, number][] = [
    ["Demo Discs", 13, 9],
    ["Sample Spinners", 11, 13],
    ["Test Flyers", 15, 12],
  ];
  for (const [i, [opp, us, them]] of results.entries()) {
    const m = await db.match.create({
      data: {
        teamId: team.id,
        tournamentId: tournament.id,
        opponentName: opp,
        startsAt: at(-20 + (i === 2 ? 1 : 0), 4 + i * 2),
        location: "Demo City, Field 1",
        status: "COMPLETED",
        round: i === 2 ? "Final" : "Pool A",
        ourScore: us,
        theirScore: them,
        spiritScore: 12,
      },
    });
    let goalsLeft = us,
      assistsLeft = us;
    await db.matchStatistic.createMany({
      data: players.slice(0, 10).map((p, j) => {
        const g = j < 9 ? Math.min(goalsLeft, (j + i) % 3) : goalsLeft;
        goalsLeft -= g;
        const a = j < 9 ? Math.min(assistsLeft, (j + i + 1) % 3) : assistsLeft;
        assistsLeft -= a;
        return {
          matchId: m.id,
          playerId: p.id,
          goals: g,
          assists: a,
          blocks: (j + i) % 2,
          catches: 4 + ((j * 3 + i) % 7),
          turnovers: (j + i) % 3 === 0 ? 1 : 0,
        };
      }),
    });
  }
  await db.match.create({
    data: {
      teamId: team.id,
      opponentName: "Demo Discs",
      startsAt: at(10, 10),
      location: "Demo Ground",
      status: "SCHEDULED",
    },
  });
  await db.match.create({
    data: {
      teamId: team.id,
      opponentName: "Practice Squad",
      startsAt: at(17, 10),
      location: "Demo Ground",
      status: "SCHEDULED",
      round: "Friendly",
    },
  });

  const admin = await db.user.findFirstOrThrow({ where: { teamId: team.id, role: "SUPER_ADMIN" } });
  await db.announcement.createMany({
    data: [
      {
        teamId: team.id,
        authorId: admin.id,
        title: "Welcome to the JUMBISH platform (demo)",
        body: "This is seeded demo content for development. Replace it with real announcements.",
        pinned: true,
      },
      {
        teamId: team.id,
        authorId: admin.id,
        title: "Bring light and dark jerseys",
        body: "Demo announcement: carry both jerseys to every training session.",
      },
    ],
  });
  console.log("Demo data created. Demo users share password: Jumbish-dev-2026");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
