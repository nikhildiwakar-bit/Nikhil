/**
 * Removes the fictional demo records that `SEED_DEMO=true` creates (used by the
 * automated tests). It matches only those exact demo names/e-mails, so the
 * real roster and anything the team entered are never touched.
 * Usage: npm run db:remove-demo
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const DEMO_EMAILS = [
  "teamadmin@jumbish.local",
  "coach@jumbish.local",
  "coach2@jumbish.local",
  "player@jumbish.local",
];
const DEMO_OPPONENTS = ["Demo Discs", "Sample Spinners", "Test Flyers", "Practice Squad"];

async function main() {
  const demoPlayers = (await db.player.findMany({ select: { id: true, fullName: true } }))
    .filter((p) => /^Demo Player \d+$/.test(p.fullName))
    .map((p) => p.id);
  const result = await db.$transaction([
    db.match.deleteMany({
      where: { opponentName: { in: DEMO_OPPONENTS }, location: { startsWith: "Demo" } },
    }),
    db.tournament.deleteMany({ where: { name: "Demo Open 2026" } }),
    db.trainingSession.deleteMany({ where: { location: "Demo Ground" } }),
    db.announcement.deleteMany({
      where: {
        OR: [
          { title: "Welcome to the JUMBISH platform (demo)" },
          { title: "Bring light and dark jerseys", body: { startsWith: "Demo announcement" } },
        ],
      },
    }),
    db.player.deleteMany({ where: { id: { in: demoPlayers } } }),
    db.coach.deleteMany({ where: { fullName: { in: ["Demo Coach A", "Demo Coach B"] } } }),
    db.user.deleteMany({ where: { email: { in: DEMO_EMAILS } } }),
  ]);
  const [matches, tournaments, trainings, announcements, players, coaches, users] = result.map(
    (r) => r.count,
  );
  console.log(
    `Removed demo data: ${players} players, ${coaches} coaches, ${users} logins, ${matches} matches, ${tournaments} tournaments, ${trainings} training sessions, ${announcements} announcements.`,
  );
  console.log(`Players now: ${await db.player.count()}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
