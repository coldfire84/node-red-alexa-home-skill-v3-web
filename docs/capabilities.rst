.. _capabilities:

**********************
Supported Capabilities
**********************
Each device you define has one or more interfaces (the "Interfaces" list in the device form). Alexa gets every interface. Google gets the interfaces that have a matching Google trait, and only for device types Google supports. A device of another type, or with no interface Google supports, is not sent to Google at all.

Device Types
############
The device form marks each device type with the assistants that support it.

.. list-table::
   :header-rows: 1
   :widths: 40 20 20

   * - Device type
     - Alexa
     - Google
   * - Activity/ Scene
     - Yes
     - Yes
   * - Contact Sensor
     - Yes
     - No
   * - Exterior Blind
     - Yes
     - Yes
   * - Fan
     - Yes
     - Yes
   * - Interior Blind
     - Yes
     - Yes
   * - Light/ Bulb
     - Yes
     - Yes
   * - Motion Sensor
     - Yes
     - No
   * - Multimedia
     - Yes
     - Yes
   * - Smart Lock
     - Yes
     - Yes
   * - Smart Plug/ Outlet
     - Yes
     - Yes
   * - Smart Switch
     - Yes
     - Yes
   * - Speaker
     - Yes
     - Yes
   * - Temperature Sensor
     - Yes
     - No
   * - Thermostat/ HVAC
     - Yes
     - Yes
   * - Advanced/ Other
     - Yes
     - No

Interfaces
##########

.. list-table::
   :header-rows: 1
   :widths: 16 22 22 40

   * - Interface
     - Alexa interface
     - Google trait
     - What you can do
   * - Brightness
     - BrightnessController
     - Brightness
     - Set a percentage; with Alexa also increase, decrease or dim by an amount. "Alexa, set Lounge Light to 50%", "Hey Google, set Lounge Light to 50%".
   * - Channel
     - ChannelController
     - Channel (see note 1)
     - Change channel by number, or by name with Alexa. "Alexa, change channel to 101 on Lounge TV".
   * - Color
     - ColorController
     - ColorSetting
     - Set a colour by name. "Alexa, set Lounge Light to green".
   * - Color Temperature
     - ColorTemperatureController
     - ColorSetting
     - Set a shade of white by name or in kelvin; with Alexa also warmer or cooler. "Alexa, set Lounge Light to warm white".
   * - Contact Sensor
     - ContactSensor
     - None
     - No commands. Ask for its state, or use it to start an Alexa routine (turn on Report State). "Alexa, is Kitchen Window open?"
   * - Input
     - InputController
     - InputSelector (see note 1)
     - Select an input: HDMI 1 to HDMI 4, Phono, Aux 1, Aux 2 or Media Player. "Alexa, change the input to HDMI 1 on AV Receiver".
   * - Lock
     - LockController
     - LockUnlock
     - Lock and unlock. Google can ask for a PIN first (Google Home 2FA in the device form). "Alexa, lock Front Door".
   * - Motion Sensor
     - MotionSensor
     - None
     - No commands. Use it to start an Alexa routine (turn on Report State).
   * - Percentage
     - PercentageController
     - None
     - Set a percentage, increase or decrease. "Alexa, set Bedroom Fan to 50%".
   * - Playback
     - PlaybackController
     - MediaState (see note 2)
     - Play, pause, stop, fast forward, rewind, next, previous and start over. "Alexa, pause Kitchen TV".
   * - Power
     - PowerController
     - OnOff
     - Turn on and off. "Alexa, turn on Kitchen Light", "Hey Google, turn off Kitchen Light".
   * - Range
     - RangeController
     - OpenClose (blinds), FanSpeed (fans and thermostats)
     - Blinds: 0 (closed) to 100 (open), with open, close, raise and lower. Other devices: 0 to 10, with low (1), medium (5) and high (10); Google offers fan speeds 1 to 10. "Alexa, open Kitchen Blind", "Alexa, set the fan speed on Bedroom Fan to 3".
   * - Scene
     - SceneController
     - Scene
     - Activate a scene. "Alexa, turn on Movie Night", "Hey Google, activate Movie Night".
   * - Speaker
     - Speaker
     - Volume (see note 1)
     - Set the volume, raise or lower it, mute and unmute. "Alexa, set the volume on AV Receiver to 50".
   * - Speaker (basic)
     - StepSpeaker
     - None
     - Raise or lower the volume in steps, mute and unmute, for speakers that cannot be set to a level. "Alexa, turn up the volume on AV Receiver".
   * - Temperature Sensor
     - TemperatureSensor
     - None
     - No commands. "Alexa, what is the temperature in the Lounge?"
   * - Thermostat
     - ThermostatController (single setpoint)
     - TemperatureSetting
     - Set a temperature and change mode; with Alexa also raise or lower the temperature by an amount. "Alexa, set Thermostat to 21 degrees", "Hey Google, set Thermostat to 21 degrees". See note 3.

Notes:

1. The service sends these Google commands to Node-RED, but the current Node-RED nodes (node-red-contrib-alexa-smart-home 0.4.68) pass only some of them to your flow: Google channel changes, input changes and mute are not passed on, and the node shows a "Google Assistant command unsupported!" warning instead. Use Alexa for these. Setting or changing the volume level with Google works.
2. Google gets the MediaState trait, which has no commands, so playback commands work with Alexa only.
3. Google always uses degrees Celsius in thermostat commands and state, whatever scale the device is set to. The service passes temperatures between Google and Node-RED unchanged, so use Celsius for a thermostat you control with Google.

Thermostat Modes
################
A thermostat offers the modes you tick in the device form: Auto, Cool, Heat, Eco, On and Off. It needs Heat or Cool (Alexa requires one of them). On is a Google mode, so Alexa does not get it.

Limits and Ranges
#################
* Alexa accepts at most 300 devices per account. Devices beyond that (counted from the lowest device number) are not sent to Alexa.
* A thermostat can have a minimum and maximum temperature. A request to set a temperature outside the range is refused before it reaches Node-RED; requests to raise or lower the temperature are not checked, so your flow should keep to the thermostat's own limits.
* Color Temperature needs a range in whole kelvin, from 1000 to 10000. Alexa's named shades run from 2200 (warm white) to 7000 (cool white).

.. tip:: Alexa features vary by region and language. Amazon lists them on its `list of interfaces <https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html>`_ page.
