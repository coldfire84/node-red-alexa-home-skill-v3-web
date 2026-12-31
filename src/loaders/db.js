///////////////////////////////////////////////////////////////////////////
// Depends
///////////////////////////////////////////////////////////////////////////
const config = require('../config/settings');
var mongoose = require('../models/mongoose');
var logger = require('./logger'); // Moved to own module
///////////////////////////////////////////////////////////////////////////
// Variables
///////////////////////////////////////////////////////////////////////////
// MongoDB Settings. The credentials go to the driver as options, never
// inside the connection string, so no error text can echo them
const mongo_host = config.get().MONGO_HOST;
const mongo_port = config.get().MONGO_PORT;
const mongo_url = 'mongodb://' + mongo_host + ':' + mongo_port + '/users';
var mongoose_connection = mongoose.connection;
// An error as its name and code, with where it was connecting to: the
// driver's message can hold the connection string
const errorText = (error) =>
  (error && (error.codeName || error.code || error.name)) +
  ' (' +
  mongo_host +
  ':' +
  mongo_port +
  ')';
///////////////////////////////////////////////////////////////////////////
// Connect to Mongo Instance
///////////////////////////////////////////////////////////////////////////
mongoose_connection.on('connecting', function () {
  logger.log(
    'info',
    '[Core] Connecting to MongoDB: ' + mongo_url
  );
});
mongoose_connection.on('error', function (error) {
  logger.log('error', '[Core] MongoDB connection error: ' + errorText(error));
  //mongoose.disconnect();
});
mongoose_connection.on('connected', function () {
  logger.log('info', '[Core] MongoDB connected!');
});
mongoose_connection.once('open', function () {
  logger.log('info', '[Core] MongoDB connection opened!');
});
mongoose_connection.on('reconnected', function () {
  logger.log('info', '[Core] MongoDB reconnected!');
});
mongoose_connection.on('disconnected', function () {
  logger.log('warn', '[Core] MongoDB disconnected!');
});

exports.connect = () => {
  mongoose
    .connect(mongo_url, {
      auth: {
        username: config.get().MONGO_USER,
        password: config.get().MONGO_PASSWORD,
      },
      authSource: 'users',
      // TCP keep-alive is always on in the current driver
      socketTimeoutMS: 30000,
      keepAliveInitialDelay: 30000,
    })
    .catch((error) =>
      logger.log('error', '[Core] Error connecting to MongoDB: ' + errorText(error))
    );
};
