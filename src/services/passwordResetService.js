const crypto = require("crypto");
const bcrypt = require("bcrypt");
const prisma = require("../config/database");
const { sendPasswordResetOtp } = require("./emailService");

const OTP_LIFETIME_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const RESET_TOKEN_LIFETIME_MS = 10 * 60 * 1000;
const PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,}$/;
const INVALID_OTP_MESSAGE =
  "This OTP is invalid or has expired. Request a new code.";
const INVALID_RESET_TOKEN_MESSAGE =
  "The password reset authorization is invalid or has expired.";

function createError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function hashResetToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function findActiveUser(email) {
  if (!email) {
    return null;
  }

  return prisma.user.findFirst({
    where: {
      email: { equals: email, mode: "insensitive" },
      deletedAt: null,
    },
    select: { id: true, email: true },
  });
}

async function issuePasswordResetOtp(email) {
  const normalizedEmail = normalizeEmail(email);
  const user = await findActiveUser(normalizedEmail);

  if (!user) {
    return;
  }

  const now = new Date();
  const existingChallenge = await prisma.passwordResetChallenge.findUnique({
    where: { userId: user.id },
  });

  if (
    existingChallenge &&
    existingChallenge.resendAvailableAt.getTime() > now.getTime()
  ) {
    return;
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);
  const challengeData = {
    otpHash,
    otpExpiresAt: new Date(now.getTime() + OTP_LIFETIME_MS),
    failedAttempts: 0,
    resendAvailableAt: new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS),
    verifiedAt: null,
    resetTokenHash: null,
    resetTokenExpiresAt: null,
  };

  if (existingChallenge) {
    const updated = await prisma.passwordResetChallenge.updateMany({
      where: {
        userId: user.id,
        resendAvailableAt: { lte: now },
      },
      data: challengeData,
    });

    if (updated.count !== 1) {
      return;
    }
  } else {
    try {
      await prisma.passwordResetChallenge.create({
        data: { userId: user.id, ...challengeData },
      });
    } catch (error) {
      if (error.code === "P2002") {
        return;
      }
      throw error;
    }
  }

  try {
    await sendPasswordResetOtp(user.email, otp);
  } catch (error) {
    const errorCode = error.code || error.cause?.code;
    if (["EDNS", "ENOTFOUND", "EAI_AGAIN"].includes(errorCode)) {
      console.error(
        "Password reset email delivery failed: SMTP host DNS lookup failed. Verify SMTP_HOST and backend DNS connectivity.",
      );
    } else {
      console.error(
        "Password reset email delivery failed:",
        errorCode || error.name,
      );
    }
  }
}

async function verifyPasswordResetOtp(email, submittedOtp) {
  const normalizedEmail = normalizeEmail(email);
  const user = await findActiveUser(normalizedEmail);

  if (!user || typeof submittedOtp !== "string") {
    throw createError(INVALID_OTP_MESSAGE);
  }

  const challenge = await prisma.passwordResetChallenge.findUnique({
    where: { userId: user.id },
  });
  const now = new Date();

  if (
    !challenge ||
    !challenge.otpHash ||
    !challenge.otpExpiresAt ||
    challenge.otpExpiresAt <= now ||
    challenge.failedAttempts >= OTP_MAX_ATTEMPTS ||
    challenge.verifiedAt
  ) {
    throw createError(INVALID_OTP_MESSAGE);
  }

  const isValidOtp = await bcrypt.compare(submittedOtp, challenge.otpHash);

  if (!isValidOtp) {
    const attempt = await prisma.passwordResetChallenge.updateMany({
      where: {
        id: challenge.id,
        otpHash: challenge.otpHash,
        otpExpiresAt: { gt: now },
        failedAttempts: { lt: OTP_MAX_ATTEMPTS },
        verifiedAt: null,
      },
      data: { failedAttempts: { increment: 1 } },
    });

    if (attempt.count !== 1) {
      throw createError(INVALID_OTP_MESSAGE);
    }

    const updatedChallenge =
      await prisma.passwordResetChallenge.findUnique({
        where: { id: challenge.id },
        select: { failedAttempts: true },
      });

    if (updatedChallenge?.failedAttempts >= OTP_MAX_ATTEMPTS) {
      await prisma.passwordResetChallenge.updateMany({
        where: {
          id: challenge.id,
          otpHash: challenge.otpHash,
        },
        data: { otpHash: null, otpExpiresAt: null },
      });
    }

    throw createError(INVALID_OTP_MESSAGE);
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  const resetTokenExpiresAt = new Date(
    now.getTime() + RESET_TOKEN_LIFETIME_MS,
  );
  const consumedOtp = await prisma.passwordResetChallenge.updateMany({
    where: {
      id: challenge.id,
      otpHash: challenge.otpHash,
      otpExpiresAt: { gt: now },
      failedAttempts: { lt: OTP_MAX_ATTEMPTS },
      verifiedAt: null,
    },
    data: {
      otpHash: null,
      otpExpiresAt: null,
      verifiedAt: now,
      resetTokenHash: hashResetToken(resetToken),
      resetTokenExpiresAt,
    },
  });

  if (consumedOtp.count !== 1) {
    throw createError(INVALID_OTP_MESSAGE);
  }

  return {
    resetToken,
    expiresIn: RESET_TOKEN_LIFETIME_MS / 1000,
  };
}

async function resetPassword(resetToken, newPassword) {
  if (
    typeof newPassword !== "string" ||
    !PASSWORD_REGEX.test(newPassword)
  ) {
    throw createError(
      "Password must be at least 8 characters and include uppercase, lowercase, number and special character.",
    );
  }

  if (typeof resetToken !== "string" || !resetToken) {
    throw createError(INVALID_RESET_TOKEN_MESSAGE);
  }

  const tokenHash = hashResetToken(resetToken);
  const now = new Date();
  const challenge = await prisma.passwordResetChallenge.findFirst({
    where: {
      resetTokenHash: tokenHash,
      resetTokenExpiresAt: { gt: now },
      verifiedAt: { not: null },
      user: { is: { deletedAt: null } },
    },
    select: { id: true, userId: true },
  });

  if (!challenge) {
    throw createError(INVALID_RESET_TOKEN_MESSAGE);
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);

  await prisma.$transaction(async (transaction) => {
    const consumedToken =
      await transaction.passwordResetChallenge.deleteMany({
        where: {
          id: challenge.id,
          resetTokenHash: tokenHash,
          resetTokenExpiresAt: { gt: new Date() },
        },
      });

    if (consumedToken.count !== 1) {
      throw createError(INVALID_RESET_TOKEN_MESSAGE);
    }

    await transaction.user.update({
      where: { id: challenge.userId },
      data: { passwordHash },
    });
  });
}

module.exports = {
  issuePasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
};
