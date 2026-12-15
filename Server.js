require("dotenv").config();

//importing app.js instance
const app = require("./src/app");
const redisClient = require("./src/config/redis");

const PORT = process.env.PORT || 3000;

redisClient.connect().catch((error) => {
  console.error("Redis connection failed:", error.message);
});
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
