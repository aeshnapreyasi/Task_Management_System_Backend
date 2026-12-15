const redisClient = require( "../src/config/redis");

//getting cached data from redis 
async function getCachedData(key) {
  try {
    if(!redisClient.isReady) return null; // checking whether redis client is ready or not, if not then return null

    const cachedData = await redisClient.get(key); // getting data from redis using key 
    return cachedData ? JSON.parse(cachedData) : null;  // if data is present then parse it and return it, else return null 
  } catch (error){
    console.error("Error in getting cached data:", error);
    return null;
  }
}

// Store data in redis with TTL 
const REDIS_TTL = Number(process.env.REDIS_TTL) || 60; // default TTL of 60 seconds if not set in environment variables
async function setCachedData(key, data, ttlInSeconds = REDIS_TTL) {
  try{
    if(!redisClient.isReady) return false; // cheaking whether redis client is ready or not, if not the return false
    
    await redisClient.set(key, JSON.stringify(data), {
      EX: ttlInSeconds, //setting the time to live (expiryTime) for the cached data in seconds 
    });
    return true;  
  } catch(error){
    console.error("Error in setting cached data:", error.message);
    return false;
  }
}

//Delete cached data from redis 
async function deleteCachedData(key) {
  try{
    if(!redisClient.isReady) return false; //checking whether redis client is ready or not, if not then return false

    await redisClient.del(key); // deleting the cached data from redis using key 

    return true;
  } catch(error) {
    console.error("Error in deleting cached data:", error.message);
    return false;
  }
}

async function deleteDashboardAnalyticsCache(userRole, userId) {
  return deleteCachedData(`dashboard-analytics:v3:${userRole}:${userId}`);
}

module.exports = {
  getCachedData,
  setCachedData,
  deleteCachedData,
  deleteDashboardAnalyticsCache,
}
  

