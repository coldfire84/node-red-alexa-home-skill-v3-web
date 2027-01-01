var mongoose = require('./mongoose');
var Schema = mongoose.Schema;
var AutoIncrement = require('./sequence');

var Devices = new Schema({
  username: String,
  endpointId: Number,
  friendlyName: String,
  description: String,
  capabilities: [],
  displayCategories: [String],
  validRange: {
    minimumValue: Number,
    maximumValue: Number,
    scale: String,
  },
  cookie: {
    extraDetail1: String,
    extraDetail2: String,
    extraDetail3: String,
    extraDetail4: String,
  },
  reportState: Boolean,
  state: Schema.Types.Mixed,
  attributes: Schema.Types.Mixed,
  // A lock's PIN revision, written with the PIN (services/lock-pin.js)
  pinGeneration: String,
  // When a waiting Alexa "no motion" report is due, until it is sent
  // (services/motion-report-gap.js); kept so a restart does not lose it
  alexaMotionDue: Date,
  // When motion was last stored, so the 30 seconds hold across a restart
  alexaMotionDetectedAt: Date,
});

Devices.plugin(AutoIncrement, { inc_field: 'endpointId' });
// Every account's devices are read by username (discovery, SYNC, the
// 300-device limit). A database that already has this index (username_1,
// ascending, not unique) is left as it is; one without it gets it.
Devices.index({ username: 1 });
// A saved device (added, edited or restored): state for the account's
// devices is looked up again, not answered from the cache of devices it
// did not have (services/state-messages.js)
Devices.post('save', function (doc) {
  require('../services/state-messages').forgetAccount(doc.username);
});

module.exports = mongoose.model('Devices', Devices);

// attributes{..} will replace validRange { minimumValue, maximumValue, scale}
// attributes : {
//     colorModel: String,
//     colorTemperatureRange: {
//         temperatureMinK: Number,
//         temperatureMaxK: Number
//     },
//     contact: String,
//     motion: String,
//     temperatureRange: {
//         temperatureMin: Number,
//         temperatureMax: Number,
//     },
//     temperatureScale: String,
//     thermostatModes: [],
//     availableModes: Schema.Types.Mixed,
//     availableToggles: Schema.Types.Mixed,
//     availableFanSpeeds: Schema.Types.Mixed,
//     sceneReversible: Boolean,
//     roomHint: String,
//     require2FA: boolean,
//     type2FA: String,
//     pin: String
// }
