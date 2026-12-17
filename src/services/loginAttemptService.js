// this file used to count the login attempts and to lock the accounts temporarily

const redisClient = require("../config/redis");
const crypto = require("crypto");

const MAX_ATTEMPTS = Number(process.env.MAX_LOGIN_ATTEMPTS) || 3;
const LOCK_TIME = (Number(process.env.LOGIN_LOCK_TIME) || 10 * 60); // 10 mins

//Generate a seperate Redis key for each email
function getLoginKey(email) {
  const normalizedEmail = email.trim().toLowerCase();

  const emailHash = crypto
    .createHash("sha256")
    .update(normalizedEmail)
    .digest("hex");

    return{
      attemptsKey: `login:attempts:${emailHash}`,
      lockKey: `login:lock${emailHash}`,
    };
}

//Check whether the accoutn is locked
async function checkLoginLock(email, role){
  if(!redisClient.isReady){
    throw new Error("Login security service unavailable");
  }

  const { lockKey } = getLoginKey(email);
  const normalizedRole =
    typeof role === "string" ? role.trim().toUpperCase() : null;

  let remainingTime = await redisClient.ttl(lockKey);

  if (normalizedRole === "EMPLOYEE" && remainingTime >= 0) {
    await redisClient.persist(lockKey);
    remainingTime = -1;
  }

  return{
    isLocked: remainingTime === -1 || remainingTime > 0,
    remainingTime:
        remainingTime === -1 ? null : Math.max(0, remainingTime),
  };
}

//Record a failed login attempt


async function recordFailedLogin(email, role) {
  if (!redisClient.isReady) {
    throw new Error("Login security service unavailable");
  }

  const { attemptsKey, lockKey } = getLoginKey(email);
  const normalizedRole =
    typeof role === "string" ? role.trim().toUpperCase() : null;

  // Increment failed login attempts
  const attempts = await redisClient.incr(attemptsKey);

  // Set expiry for attempts counter
  if (attempts === 1) {
    await redisClient.expire(attemptsKey, LOCK_TIME);
  }

  // Lock account after maximum attempts
  if (attempts >= MAX_ATTEMPTS) {
    if (normalizedRole === "EMPLOYEE") {
      // Employee lock has no expiry
      await redisClient.set(lockKey, "1");
      await redisClient.persist(lockKey);
    } else {
      // Admin and Manager lock expires automatically
      await redisClient.set(lockKey, "1", {
        EX: LOCK_TIME,
      });
    }

    return {
      locked: true,
      attempts,
    };
  }

  return {
    locked: false,
    attempts,
  };
}

// Reset redis attempts after successful login or admin unlock
async function resetLoginAttempts(email) {
  if(!redisClient.isReady) {
    throw new Error("Login security service unavailable");
  }

  const { attemptsKey, lockKey } = getLoginKey(email);

  await redisClient.del([attemptsKey, lockKey]);
}

module.exports = {
  checkLoginLock,
  recordFailedLogin,
  resetLoginAttempts,
};