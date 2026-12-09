-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('lost', 'found');

-- CreateEnum
CREATE TYPE "ItemStatus" AS ENUM ('Open', 'Claimed', 'Archived');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('Pending', 'Approved', 'Rejected');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('Pending', 'Confirmed', 'Dismissed');

-- CreateTable
CREATE TABLE "items" (
    "id" UUID NOT NULL,
    "type" "ItemType" NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "image_path" TEXT,
    "status" "ItemStatus" NOT NULL DEFAULT 'Open',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "claims" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "claimant_id" UUID NOT NULL,
    "claim_type" TEXT NOT NULL,
    "verification_answers" JSONB NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'Pending',
    "reviewed_by_id" UUID,
    "review_notes" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "item_id" UUID,
    "matched_item_id" UUID,
    "claim_id" UUID,
    "dedupe_key" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lost_found_matches" (
    "id" UUID NOT NULL,
    "lost_item_id" UUID NOT NULL,
    "found_item_id" UUID NOT NULL,
    "match_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "match_status" "MatchStatus" NOT NULL DEFAULT 'Pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lost_found_matches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "items_type_idx" ON "items"("type");

-- CreateIndex
CREATE INDEX "items_category_idx" ON "items"("category");

-- CreateIndex
CREATE INDEX "items_status_idx" ON "items"("status");

-- CreateIndex
CREATE INDEX "items_created_by_id_idx" ON "items"("created_by_id");

-- CreateIndex
CREATE INDEX "items_date_idx" ON "items"("date");

-- CreateIndex
CREATE INDEX "claims_item_id_idx" ON "claims"("item_id");

-- CreateIndex
CREATE INDEX "claims_claimant_id_idx" ON "claims"("claimant_id");

-- CreateIndex
CREATE INDEX "claims_status_idx" ON "claims"("status");

-- CreateIndex
CREATE INDEX "claims_reviewed_by_id_idx" ON "claims"("reviewed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "claims_item_id_claimant_id_key" ON "claims"("item_id", "claimant_id");

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_idx" ON "notifications"("user_id", "is_read");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_item_id_idx" ON "notifications"("item_id");

-- CreateIndex
CREATE INDEX "notifications_claim_id_idx" ON "notifications"("claim_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_dedupe_key_key" ON "notifications"("user_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "lost_found_matches_lost_item_id_idx" ON "lost_found_matches"("lost_item_id");

-- CreateIndex
CREATE INDEX "lost_found_matches_found_item_id_idx" ON "lost_found_matches"("found_item_id");

-- CreateIndex
CREATE INDEX "lost_found_matches_match_status_idx" ON "lost_found_matches"("match_status");

-- CreateIndex
CREATE UNIQUE INDEX "lost_found_matches_lost_item_id_found_item_id_key" ON "lost_found_matches"("lost_item_id", "found_item_id");

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_claimant_id_fkey" FOREIGN KEY ("claimant_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "claims" ADD CONSTRAINT "claims_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_matched_item_id_fkey" FOREIGN KEY ("matched_item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_found_matches" ADD CONSTRAINT "lost_found_matches_lost_item_id_fkey" FOREIGN KEY ("lost_item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_found_matches" ADD CONSTRAINT "lost_found_matches_found_item_id_fkey" FOREIGN KEY ("found_item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
