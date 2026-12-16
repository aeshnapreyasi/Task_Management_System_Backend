const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const redisClient = require("../config/redis");

const commonOptions = {
  standardHeaders: true,
  legacyHeaders: false,
};

const OTP_REQUEST_LIMIT = 5;
const OTP_REQUEST_WINDOW_SECONDS = 60 * 60;
const OTP_REQUEST_ERROR = {
  success: false,
  message: "Too many password reset requests. Please try again later.",
};
const REDIS_UNAVAILABLE_ERROR = {
  success: false,
  message: "Password reset service is temporarily unavailable.",
};

function getOtpRequestKey(email) {
  const normalizedEmail = email.trim().toLowerCase();
  const emailHash = crypto
    .createHash("sha256")
    .update(normalizedEmail)
    .digest("hex");

  return `password-reset:otp-requests:${emailHash}`;
}

async function requestOtpLimiter(req, res, next) {
  const email =
    typeof req.body?.email === "string" ? req.body.email.trim() : "";

  if (!email) {
    return next();
  }

  if (!redisClient.isReady) {
    return res.status(503).json(REDIS_UNAVAILABLE_ERROR);
  }

  const script = `
    local attempts = redis.call("INCR", KEYS[1])
    local ttl = redis.call("TTL", KEYS[1])

    if attempts == 1 or ttl < 0 then
      redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
      ttl = tonumber(ARGV[1])
    end

    return {attempts, ttl}
  `;

  try {
    const [attempts, ttl] = await redisClient.eval(script, {
      keys: [getOtpRequestKey(email)],
      arguments: [String(OTP_REQUEST_WINDOW_SECONDS)],
    });

    if (Number(attempts) > OTP_REQUEST_LIMIT) {
      res.set("Retry-After", String(Math.max(1, Number(ttl))));
      return res.status(429).json(OTP_REQUEST_ERROR);
    }

    return next();
  } catch (error) {
    console.error(
      "Password reset rate limit check failed:",
      error.code || error.name,
    );
    return res.status(503).json(REDIS_UNAVAILABLE_ERROR);
  }
}

const verifyOtpLimiter = rateLimit({
  ...commonOptions,
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: {
    success: false,
    message: "Too many code verification attempts. Please try again later.",
  },
});

const resetPasswordLimiter = rateLimit({
  ...commonOptions,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: {
    success: false,
    message: "Too many password reset attempts. Please try again later.",
  },
});

module.exports = {
  requestOtpLimiter,
  verifyOtpLimiter,
  resetPasswordLimiter,
};
