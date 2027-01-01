# 8. Humidity as an interface

- Status: accepted
- Date: 2027-01-01

## Context

People asked for room humidity from their sensors and thermostats
(issue #156). Some sent it as `percentage`, which is the Percentage
interface (a fan's speed, say), so Alexa showed a percentage control rather
than a reading.

Amazon has an interface for it, `Alexa.HumiditySensor`, with one
property, `relativeHumidity`, "a number (double) between 0 and 100,
inclusive". Google has no humidity sensor trait for these device types;
its `TemperatureSetting` trait has `thermostatHumidityAmbient` for a
thermostat, "between 0 and 100". Google says each Report State "overwrites
all data for that trait", and lists the room temperature among the trait's
states.

## Options

- A. A new device type, Humidity sensor. Alexa and Google would list a
  second device for the same sensor, and a thermostat could not show its
  humidity.
- B. Humidity as an interface that a temperature sensor or a thermostat
  may tick, like Temperature sensor. One device shows both values, and
  the interface says what Alexa discovers.
- C. Accept `humidity` in state for every temperature sensor and
  thermostat, with no interface. Nothing to tick, but Alexa would be told
  about humidity for devices that never report it, and there would be no
  way to stop it.

## Decision

B. The interface is `HumiditySensor` (Humidity on the device form), for
temperature sensors and thermostats. The rules are in
`src/services/humidity.js`.

- Declared as soon as it is ticked. The save sends Alexa the change
  (AddOrUpdateReport) and Google a Request Sync, as for any edit. Until
  the first reading, state leaves humidity out rather than making one up.
- Node-RED sends `humidity`, a number from 0 to 100. A value outside
  that is refused with an alert to the account's Node-RED. A reading for a
  device without the interface is dropped without an alert, so the rest of
  the message still applies.
- `humidityTime`, written by the service only when the value changes,
  is the reading's own sample time for Alexa.
- The write is conditional on the interface in the same update, so a
  reading applied just as the interface is unticked cannot store it again.
  Unticking removes the stored reading.
- Google gets `thermostatHumidityAmbient` only on a complete
  TemperatureSetting state: mode, setpoint and room temperature.

Exception recorded: thermostats without a room temperature have always
reported TemperatureSetting without `thermostatTemperatureAmbient`.
Sending the trait only with it would stop Google QUERY and Report State
for them, which work today, so that stays. Humidity is sent only with the
room temperature, so it never widens the exception. A thermostat with no
valid mode or setpoint is answered `deviceNotReady` in QUERY, and its
trait is left out of Report State.

Humidity for Google on temperature sensors, and Google's other sensor
traits, are left for a later review of Google support as a whole.

## Consequences

- Version 0.6.0 of the Node-RED nodes is needed to send `humidity`;
  older state nodes refuse names they do not know.
- The vendored Alexa schema predates the interface. The tests add it in
  `test/specs/alexa-schema-supplement.js`, from Amazon's interface page,
  and still check the vendored file's SHA-256.
- Amazon lists no voice request for humidity, so the help promises none:
  Alexa gets the reading and the Alexa app shows it.
