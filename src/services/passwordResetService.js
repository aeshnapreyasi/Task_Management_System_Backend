const crypto = require("crypto");
const bcrypt = require("bcrypt");
const prisma = require("../config/database");
const redisClient = require("../config/redis");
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

function challengeKey(userId) {
  return `password-reset:challenge:${userId}`;
}

function resetTokenKey(tokenHash) {
  return `password-reset:token:${tokenHash}`;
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

async function getChallenge(userId) {
  const value = await redisClient.get(challengeKey(userId));
  return value ? JSON.parse(value) : null;
}

async function saveChallenge(userId, challenge, ttlMs) {
  await redisClient.set(challengeKey(userId), JSON.stringify(challenge), {
    PX: ttlMs,
  });
}

async function issuePasswordResetOtp(email) {
  const normalizedEmail = normalizeEmail(email);
  const user = await findActiveUser(normalizedEmail);

  if (!user) {
    throw createError("This email address is not registered.", 404);
  }

  const now = Date.now();
  const existingChallenge = await getChallenge(user.id);

  if (
    existingChallenge &&
    existingChallenge.resendAvailableAt > now
  ) {
    return;
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);

  await saveChallenge(
    user.id,
    {
      otpHash,
      otpExpiresAt: now + OTP_LIFETIME_MS,
      failedAttempts: 0,
      resendAvailableAt: now + OTP_RESEND_COOLDOWN_MS,
      verifiedAt: null,
    },
    RESET_TOKEN_LIFETIME_MS,
  );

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

  const challenge = await getChallenge(user.id);
  const now = Date.now();

  if (
    !challenge ||
    !challenge.otpHash ||
    challenge.otpExpiresAt <= now ||
    challenge.failedAttempts >= OTP_MAX_ATTEMPTS ||
    challenge.verifiedAt
  ) {
    throw createError(INVALID_OTP_MESSAGE);
  }

  const isValidOtp = await bcrypt.compare(submittedOtp, challenge.otpHash);

  if (!isValidOtp) {
    challenge.failedAttempts += 1;
    await saveChallenge(
      user.id,
      challenge,
      Math.max(challenge.otpExpiresAt - now, 1000),
    );
    throw createError(INVALID_OTP_MESSAGE);
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashResetToken(resetToken);
  const resetTokenExpiresAt = now + RESET_TOKEN_LIFETIME_MS;

  await redisClient.set(resetTokenKey(tokenHash), user.id, {
    PX: RESET_TOKEN_LIFETIME_MS,
  });

  challenge.otpHash = null;
  challenge.otpExpiresAt = null;
  challenge.verifiedAt = now;
  await saveChallenge(
    user.id,
    challenge,
    RESET_TOKEN_LIFETIME_MS,
  );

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
  const userId = await redisClient.get(resetTokenKey(tokenHash));

  if (!userId) {
    throw createError(INVALID_RESET_TOKEN_MESSAGE);
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });

  await redisClient.del([
    resetTokenKey(tokenHash),
    challengeKey(userId),
  ]);
}

module.exports = {
  issuePasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
};
