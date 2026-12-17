
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const prisma = require("../config/database");
const redisClient = require("../config/redis");
const { sendPasswordResetOtp } = require("./emailService");

const OTP_LIFETIME_SECONDS = 5 * 60; // 5 minutes
const RESET_TOKEN_LIFETIME_SECONDS = 10 * 60; // 10 minutes
const OTP_RESEND_COOLDOWN_SECONDS = 60; // 1 minute for resending OTP to prevent abuse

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

function hashValue(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function getOtpKey(email) {
  return `password-reset:otp:${hashValue(email)}`;
}
function getOtpCooldownKey(email) { // it maintains the cooldown period for OTP requests
  return `password-reset:cooldown:${hashValue(email)}`;
}

function getResetTokenKey(token) {
  return `password-reset:token:${hashValue(token)}`;
}

function checkRedisConnection() {
  if (!redisClient.isReady) {
    throw createError("Password reset service is unavailable.", 503);
  }
}

async function reserveOtpCooldown(email) {
  const cooldownKey = getOtpCooldownKey(email);

  const result = await redisClient.set(cooldownKey, "1", { 
    EX: OTP_RESEND_COOLDOWN_SECONDS, // key will expire after the cooldown period
    NX: true, // redis key will only be set if it does not already exists
  });

  return result === "OK"; //returns true if the cooldown was successfully set, false if it already exists 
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
    select: {
      id: true,
      email: true,
    },
  });
}

// STEP 1: Generate and send OTP
async function issuePasswordResetOtp(email) {
  checkRedisConnection();

  const normalizedEmail = normalizeEmail(email);
  const user = await findActiveUser(normalizedEmail);


  if (!user) {
    return;
  }

  // Reserve the 60-second cooldown.
  const cooldownReserved = await reserveOtpCooldown(normalizedEmail);

  if (!cooldownReserved) {
    throw createError(
      "Please wait 60 seconds before requesting another OTP.",
      429,
    );
  }

  const otpKey = getOtpKey(normalizedEmail);

  try {
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);

    // Store the new hashed OTP for 5 minutes.
    await redisClient.set(otpKey, otpHash, {
      EX: OTP_LIFETIME_SECONDS,
    });

    // Send OTP to the user's email.
    await sendPasswordResetOtp(user.email, otp);
  } catch (error) {
    // Remove OTP and release cooldown if something fails.
    await redisClient.del(getOtpCooldownKey(normalizedEmail));

    throw error;
  }
}

// STEP 2: Verify OTP and generate reset token
async function verifyPasswordResetOtp(email, submittedOtp) {
  checkRedisConnection();

  const normalizedEmail = normalizeEmail(email);
  const user = await findActiveUser(normalizedEmail);

  if (!user || typeof submittedOtp !== "string") {
    throw createError(INVALID_OTP_MESSAGE);
  }

  const otpKey = getOtpKey(normalizedEmail);
  const storedOtpHash = await redisClient.get(otpKey);

  if (!storedOtpHash) {
    throw createError(INVALID_OTP_MESSAGE);
  }

  const isValidOtp = await bcrypt.compare(submittedOtp, storedOtpHash);

  if (!isValidOtp) {
    throw createError(INVALID_OTP_MESSAGE);
  }

  // Generate a secure reset token.
  const resetToken = crypto.randomBytes(32).toString("hex");
  const resetTokenKey = getResetTokenKey(resetToken);

  // Store the token's hash as the Redis key and user ID as its value.
  await redisClient.set(resetTokenKey, user.id, {
    EX: RESET_TOKEN_LIFETIME_SECONDS,
  });

  // OTP can no longer be used after successful verification.
  await redisClient.del(otpKey);

  return {
    resetToken,
    expiresIn: RESET_TOKEN_LIFETIME_SECONDS,
  };
}

// STEP 3: Reset password using the reset token
async function resetPassword(resetToken, newPassword) {
  checkRedisConnection();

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

  const resetTokenKey = getResetTokenKey(resetToken);
  const userId = await redisClient.get(resetTokenKey);

  if (!userId) {
    throw createError(INVALID_RESET_TOKEN_MESSAGE);
  }

  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      deletedAt: null,
    },
    select: {
      id: true,
    },
  });

  if (!user) {
    throw createError(INVALID_RESET_TOKEN_MESSAGE);
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);

  await prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      passwordHash,
    },
  });

  // Delete reset token after successful password update.
  await redisClient.del(resetTokenKey);
}

module.exports = {
  issuePasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
};
