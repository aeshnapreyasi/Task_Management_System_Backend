const { createClient } = require("redis"); // import the createClient function from the redis package 

const redisClient = createClient ({ // create the redis client 
  url: process.env.REDIS_URL || "redis://localhost:6379",
});

redisClient.on("error", (error) => {
  console.error("Redis Connection Error:", error.message);
});

redisClient.on("connect", () => {
  console.log("Connecting to redis...");
});

redisClient.on("ready", () =>{
  console.log("Redis connected successfully.");
}); 


module.exports = redisClient;