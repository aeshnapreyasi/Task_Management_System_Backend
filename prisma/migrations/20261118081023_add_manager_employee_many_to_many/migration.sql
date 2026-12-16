/*
  Warnings:

  - You are about to drop the column `managerId` on the `User` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "User" DROP CONSTRAINT "User_managerId_fkey";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "managerId";

-- CreateTable
CREATE TABLE "ManagerEmployee" (
    "id" UUID NOT NULL,
    "managerId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManagerEmployee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ManagerEmployee_managerId_idx" ON "ManagerEmployee"("managerId");

-- CreateIndex
CREATE INDEX "ManagerEmployee_employeeId_idx" ON "ManagerEmployee"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "ManagerEmployee_managerId_employeeId_key" ON "ManagerEmployee"("managerId", "employeeId");

-- AddForeignKey
ALTER TABLE "ManagerEmployee" ADD CONSTRAINT "ManagerEmployee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerEmployee" ADD CONSTRAINT "ManagerEmployee_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
