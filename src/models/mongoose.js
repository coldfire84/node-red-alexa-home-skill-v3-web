'use strict';
// Mongoose with the settings every model relies on; models require this
// instead of 'mongoose' so the settings apply wherever the models are loaded
// (the app, the scripts and the tests).
const mongoose = require('mongoose');

// Mongoose 6 dropped query filter fields that are not in the schema; Mongoose 7
// and later keep them by default. Keep the earlier behaviour.
mongoose.set('strictQuery', true);

module.exports = mongoose;
