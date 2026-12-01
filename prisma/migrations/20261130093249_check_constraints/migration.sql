-- Business-rule CHECK constraints (Prisma has no native syntax for these).
ALTER TABLE "Player" ADD CONSTRAINT "player_jersey_range" CHECK ("jerseyNumber" IS NULL OR "jerseyNumber" BETWEEN 0 AND 99);
ALTER TABLE "TrainingSession" ADD CONSTRAINT "training_time_order" CHECK ("endsAt" > "startsAt");
ALTER TABLE "Tournament" ADD CONSTRAINT "tournament_date_order" CHECK ("endDate" >= "startDate");
ALTER TABLE "Match" ADD CONSTRAINT "match_scores_non_negative" CHECK (("ourScore" IS NULL OR "ourScore" >= 0) AND ("theirScore" IS NULL OR "theirScore" >= 0));
ALTER TABLE "Match" ADD CONSTRAINT "match_spirit_range" CHECK ("spiritScore" IS NULL OR "spiritScore" BETWEEN 0 AND 20);
ALTER TABLE "MatchStatistic" ADD CONSTRAINT "stat_non_negative" CHECK ("goals" >= 0 AND "assists" >= 0 AND "blocks" >= 0 AND "catches" >= 0 AND "turnovers" >= 0);
ALTER TABLE "RateLimit" ADD CONSTRAINT "rate_limit_count_positive" CHECK ("count" >= 0);
-- Case-insensitive uniqueness for e-mail (application also lower-cases).
CREATE UNIQUE INDEX "User_email_lower_key" ON "User" (LOWER("email"));
