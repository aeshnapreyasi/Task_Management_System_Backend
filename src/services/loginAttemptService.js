// this file used to count the login attempts and to lock the accounts temporarily

const redisClient = require("../config/redis");
const crypto = require("crypto");

const MAX_ATTEMPTS = Number(process.env.MAX_LOGIN_ATTEMPTS) || 3;
const LOCK_TIME = Number(process.env.LOGIN_LOCK_TIME) || 10 * 60; // 10 mins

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
async function checkLoginLock(email){
  if(!redisClient.isReady){
    throw new Error("Login security service unavailable");
  }

  const { lockKey } = getLoginKey(email);

  const remainingTime = await redisClient.ttl(lockKey);

  return{
    isLocked: remainingTime > 0,
    remainingTime : Math.max(0, remainingTime),
  };
}

//Record a failed login attempt

async function recordFailedLogin(email) {
  if (!redisClient.isReady) {
    throw new Error("Login security service unavailable");
  }

  const { attemptsKey, lockKey } = getLoginKey(email);

  const script = `
    if redis.call("EXISTS", KEYS[2]) == 1 then
      return {1, 0}
    end

    local attempts = redis.call("INCR", KEYS[1])

    if attempts == 1 then
      redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
    end

    if attempts >= tonumber(ARGV[2]) then
      redis.call("SET", KEYS[2], "1", "EX", tonumber(ARGV[1]))
      return {1, attempts}
    end

    return {0, attempts}
  `;

  const result = await redisClient.eval(script, {
    keys: [attemptsKey, lockKey],
    arguments: [String(LOCK_TIME), String(MAX_ATTEMPTS)],
  });

  return {
    locked: result[0] === 1,
    attempts: result[1],
  };
}

//Reset attempts after successful login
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
}