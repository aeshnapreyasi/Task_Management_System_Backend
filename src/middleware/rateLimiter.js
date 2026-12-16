const rateLimit = require("express-rate-limit");

// Allowing ip address to attempt 3 times at a time, up to 5 login attempts per 15 minutes.
const loginIpLimiter = rateLimit ({
  windowMs: 5*60*1000, // 5 minus\
  limit: 100,
  message: {
    errors: "Too many login requests from this IP. Please try again later.",
  },
  statusCode: 429,
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  loginIpLimiter,
};