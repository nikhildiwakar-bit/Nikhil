-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- DropForeignKey
ALTER TABLE "Coach" DROP CONSTRAINT "Coach_userId_fkey";

-- DropIndex
DROP INDEX "Player_teamId_jerseyNumber_key";

-- AlterTable
ALTER TABLE "Coach" ADD COLUMN     "email" VARCHAR(254),
ADD COLUMN     "phone" VARCHAR(32),
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "gender" "Gender",
ALTER COLUMN "joinedAt" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Player_teamId_jerseyNumber_idx" ON "Player"("teamId", "jerseyNumber");

-- AddForeignKey
ALTER TABLE "Coach" ADD CONSTRAINT "Coach_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
