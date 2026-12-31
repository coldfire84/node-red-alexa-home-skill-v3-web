///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
const logger = require('./logger'); // Moved to own module
///////////////////////////////////////////////////////////////////////////
// Redis Client Config
///////////////////////////////////////////////////////////////////////////
const redisHost = config.get().REDIS_SERVER || 'redis';
const { createClient } = require('redis');
// Note: Sessions use DB #1
const client = createClient({
  url: `redis://${redisHost}:6379/1`,
});
client.on('connect', function () {
  logger.log('info', '[Redis:Session] Connecting to Redis server...');
});
client.on('ready', function () {
  logger.log('info', '[Redis:Session] Redis connection ready!');
});
client.on('reconnecting', function () {
  logger.log('info', '[Redis:Session] Attempting to reconnect to Redis server');
});
client.on('error', function (err) {
  logger.log('error', '[Redis:Session] Unable to connect to Redis server');
  console.log(err);
});

client.connect().catch(console.error);

// The session store. connect-redis 11 is an ES module only, so it is loaded
// with import().
async function createStore() {
  const { RedisStore } = await import('connect-redis');
  return new RedisStore({ client });
}

module.exports = { client, createStore };
