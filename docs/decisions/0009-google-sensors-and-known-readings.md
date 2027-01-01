# 9. Google sensors and known readings

- Status: accepted
- Date: 2027-01-01

## Context

Google has no temperature, humidity or motion sensor device types. Its
sensor guide says to use the type `SENSOR` with "the trait that covers
the data", with its query-only attribute set: "TemperatureSetting - Use
for climate temperatures (ambient air)", "TemperatureControl - Use for
non-climate temperatures". Humidity is covered by `HumiditySetting` and
motion by `OccupancySensing`.

The current `TemperatureSetting` page marks `availableThermostatModes`
as required, with no note for query-only devices. Its earlier text said
the modes were optional when `queryOnlyTemperatureSetting` is true.

The service gives a new temperature sensor 22 degrees and a new motion
sensor "not detected" (`default-state.js`), so Alexa and the Node-RED
bridge have something to start from. Google would show those values as
readings.

## Options

Google trait for temperature sensors:

- A. `TemperatureSetting`, query-only, with the room temperature only.
  What Google's sensor guide advises for air.
- B. `TemperatureControl`, query-only, with a fixed range. What Home
  Assistant sends for temperature sensors.
- C. The `THERMOSTAT` type, query-only. Google would offer a thermostat
  that cannot be set.

When a reading counts as known:

- A. A time the service writes whenever a flow reports the reading, as
  `humidityTime` already is.
- B. No defaults for temperature and motion. This changes what Alexa and
  the bridge start from.
- C. Compare the value with the default. A real 22 degrees cannot be told
  from the default.

A sensor before its first reading:

- A. SUCCESS with `online` only. Not valid: the ambient temperature and
  `occupancy` are required states.
- B. `deviceNotReady` in QUERY, as thermostats with no mode or setpoint
  already get.

## Decision

- Temperature, humidity and motion sensors go to Google as `SENSOR` with
  `TemperatureSetting` (query-only, no modes, no range), `HumiditySetting`
  (query-only) and `OccupancySensing` (no sensor configuration, as Home
  Assistant sends it, since the service knows nothing about the hardware).
  The rules are in `src/services/google-sensors.js`.
- `TemperatureControl` is the recorded fallback, chosen by one constant
  (`SENSOR_TEMPERATURE_TRAIT`). The owner tests one sensor on a test
  account, with the `google-sensors` flag on `test` and the account in
  `GOOGLE_SENSORS_TEST_ACCOUNTS`, before anyone else gets sensors. If Google reads option A badly, the constant changes.
- A reading is known once a flow has reported it: the service stores
  `temperatureTime` and `motionTime` (`src/services/readings.js`). A
  scale change removes the temperature and its time.
- Until every trait of a sensor has a known reading, QUERY answers
  `deviceNotReady`, and Report State sends only complete traits.
- Thermostats keep what they send today, including the room temperature
  they have always sent. Alexa keeps its current behaviour for now; it can
  use `readings.js` later.

## Consequences

- Existing sensors appear in Google once the service sends Google the
  device list again (the Google-linked mode of Sync devices).
- Existing sensors are not ready in Google until their flow next reports.
- Google keeps the last reading it had after a scale change until the next
  report. It stores Celsius, so that value is still right.
- If Google's answer for a query-only `TemperatureSetting` proves
  misleading, the fallback ships as a patch release.
