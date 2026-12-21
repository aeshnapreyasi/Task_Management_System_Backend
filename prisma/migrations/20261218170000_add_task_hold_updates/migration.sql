DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_enum
        WHERE enumtypid = '"TaskStatus"'::regtype
          AND enumlabel = 'ON_HOLD'
    ) THEN
        ALTER TYPE "TaskStatus" ADD VALUE 'ON_HOLD';
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type WHERE typname = 'TaskUpdateType'
    ) THEN
        CREATE TYPE "TaskUpdateType" AS ENUM ('GENERAL', 'ON_HOLD');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "TaskUpdate" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "type" "TaskUpdateType" NOT NULL,
    "remark" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskUpdate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TaskUpdate_taskId_createdAt_idx"
    ON "TaskUpdate"("taskId", "createdAt");

CREATE INDEX IF NOT EXISTS "TaskUpdate_createdById_idx"
    ON "TaskUpdate"("createdById");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TaskUpdate_taskId_fkey'
    ) THEN
        ALTER TABLE "TaskUpdate"
            ADD CONSTRAINT "TaskUpdate_taskId_fkey"
            FOREIGN KEY ("taskId") REFERENCES "Task"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'TaskUpdate_createdById_fkey'
    ) THEN
        ALTER TABLE "TaskUpdate"
            ADD CONSTRAINT "TaskUpdate_createdById_fkey"
            FOREIGN KEY ("createdById") REFERENCES "User"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;
