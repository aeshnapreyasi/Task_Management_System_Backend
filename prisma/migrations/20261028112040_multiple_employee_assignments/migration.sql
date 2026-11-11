-- Create the new assignment table
CREATE TABLE "ProjectAssignment" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectAssignment_pkey" PRIMARY KEY ("id")
);

-- Copy existing project assignments before removing Project.userId
INSERT INTO "ProjectAssignment" ("id", "projectId", "userId")
SELECT gen_random_uuid(), "id", "userId"
FROM "Project";

-- Prevent duplicate assignments
CREATE UNIQUE INDEX "ProjectAssignment_projectId_userId_key"
ON "ProjectAssignment"("projectId", "userId");

CREATE INDEX "ProjectAssignment_userId_idx"
ON "ProjectAssignment"("userId");

-- Add foreign keys
ALTER TABLE "ProjectAssignment"
ADD CONSTRAINT "ProjectAssignment_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProjectAssignment"
ADD CONSTRAINT "ProjectAssignment_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- Remove the old one-employee-per-project relationship
ALTER TABLE "Project" DROP CONSTRAINT "Project_userId_fkey";
ALTER TABLE "Project" DROP COLUMN "userId";