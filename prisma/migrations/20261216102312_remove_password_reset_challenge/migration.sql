/*
  Warnings:

  - You are about to drop the `PasswordResetChallenge` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "PasswordResetChallenge" DROP CONSTRAINT "PasswordResetChallenge_userId_fkey";

-- DropTable
DROP TABLE "PasswordResetChallenge";
