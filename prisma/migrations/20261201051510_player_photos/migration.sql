-- CreateTable
CREATE TABLE "Photo" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "mime" VARCHAR(20) NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Photo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Photo_teamId_idx" ON "Photo"("teamId");
