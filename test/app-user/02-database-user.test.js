'use strict';
// The app-user suite connects with only readWrite on users (TEST_MONGO_ROLES
// from test/prod-mongo.sh), as the web app does in production.
module.exports = require('../guards/07-database-user.test.js');
