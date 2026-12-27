'use strict';
// Mongoose with the settings every model relies on; models require this
// instead of 'mongoose' so the settings apply wherever the models are loaded
// (the app, the scripts and the tests).
const mongoose = require('mongoose');

// Mongoose 6 dropped query filter fields that are not in the schema; Mongoose 7
// and later keep them by default. Keep the earlier behaviour.
mongoose.set('strictQuery', true);

// Preview mode (PREVIEW_MODE=1, services/preview.js) shares the live
// database: no index builds and no collection creation from the models.
// The real release applies them when it replaces the live app.
if (require('../services/preview').enabled()) {
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
}

module.exports = mongoose;
