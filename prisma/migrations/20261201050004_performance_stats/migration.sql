-- AlterTable
ALTER TABLE "MatchStatistic" ADD COLUMN     "dPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "drops" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "hucks" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "oPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pointsPlayed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "skies" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "StatEvent" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatEvent_matchId_createdAt_idx" ON "StatEvent"("matchId", "createdAt");

-- AddForeignKey
ALTER TABLE "StatEvent" ADD CONSTRAINT "StatEvent_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- New counters can never go negative.
ALTER TABLE "MatchStatistic" ADD CONSTRAINT "stat_perf_non_negative" CHECK ("pointsPlayed" >= 0 AND "oPoints" >= 0 AND "dPoints" >= 0 AND "hucks" >= 0 AND "skies" >= 0 AND "drops" >= 0 AND "oPoints" + "dPoints" = "pointsPlayed");
