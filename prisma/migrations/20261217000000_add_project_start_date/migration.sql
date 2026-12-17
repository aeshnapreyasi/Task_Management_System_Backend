-- AlterTable
ALTER TABLE "Project" ADD COLUMN "startDate" DATE;

-- Preserve existing projects by using their creation date as the start date.
UPDATE "Project"
SET "startDate" = "createdAt"::date
WHERE "startDate" IS NULL;

-- Make the start date required for newly created projects.
ALTER TABLE "Project"
ALTER COLUMN "startDate" SET NOT NULL;
