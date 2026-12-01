ALTER TABLE "User"
  ADD COLUMN "entitlementVersion" TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "isPilotTrial" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "CommercialContact"
  ADD COLUMN "title" TEXT,
  ADD COLUMN "sourceSearchResultId" TEXT;

CREATE UNIQUE INDEX "CommercialContact_sourceSearchResultId_key"
  ON "CommercialContact"("sourceSearchResultId");
