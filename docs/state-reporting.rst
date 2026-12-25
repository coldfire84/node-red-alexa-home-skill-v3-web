.. _state-reporting:

***************
State Reporting
***************
State reporting lets the Alexa and Google Home apps show the state of devices that support it, such as whether a light is on, and lets Alexa routines start from sensors. To use it:

1. Turn on **Report State** for the device in My Devices (under State Reporting in the device form).
2. Send state updates to an "alexa-smart-home-v3-state" node for that device, both after commands and when the device changes by other means (see :ref:`Getting Started <getting-started>`).

Turn Report State off for any device you do not send state updates for, so Alexa does not ask for a state that is never updated.

.. _capabilities-state:

Capabilities that Support State
###############################
Not all capabilities/ traits support state updates, the table below illustrates those that do:

    ========================== ========= ===========
    Capability                 Alexa App Google Home
    ========================== ========= ===========
    BrightnessController       YES       YES
    ChannelController          NO        NO
    ColorController            YES       YES
    ColorTemperatureController YES       YES
    ContactSensor              YES       N/A
    InputController            NO        YES
    LockController             YES       YES
    MotionSensor               YES       N/A
    PercentageController       YES       N/A
    PlaybackController         NO        NO
    PowerController            YES       YES
    RangeController            YES       YES
    SceneController            NO        NO
    Speaker                    NO        YES
    StepSpeaker                NO        N/A
    TemperatureSensor          YES       N/A
    ThermostatController       YES       YES
    ========================== ========= ===========

RangeController state reaches Google for blinds, fans and thermostats only, the device types that get a Google range trait. N/A: Google does not get this interface (see :ref:`Supported Capabilities <capabilities>`). For a thermostat, Google also shows the room temperature if you send ``temperature`` state for it.

When State Reaches Alexa and Google
###################################
The service stores valid state updates, apart from those it drops as unchanged (see below). For these device types it also sends the change to Alexa and Google straight away: Light/ Bulb, Smart Plug/ Outlet, Smart Lock, Thermostat/ HVAC, Fan, Interior Blind and Exterior Blind, plus Contact Sensor and Motion Sensor (Alexa only). For other device types, the assistant reads the stored state when it asks for it, for example when you open the device in its app (only for the interfaces in the table above that the assistant gets).

The service answers at most 250 Alexa state requests per device an hour, see :ref:`Throttling <troubleshooting-throttling>`.

.. _state-payload:

Expected State Payload
######################
State payload format is *very specific*: msg.payload.state must hold one or more state elements that are relevant for the device. For example, a device that has a PowerController capability can have its state set if the following is passed to the "alexa-smart-home-v3-state" node::

    msg : {
        "acknowledge":true,
        "payload" : {
            "state" : {
                "power": "ON"
            }
        }
    }

How the state node treats msg.acknowledge:

* A message without msg.command (an "out of band" update from your own function node) is treated as acknowledged. Including ``"acknowledge": true`` does no harm.
* A message straight from an "alexa-smart-home-v3" node has msg.command, and the state node turns the command into a state update for you. It is sent only if msg.acknowledge is ``true``.
* The state node cannot turn every command into state. Relative brightness changes (AdjustBrightness) and warmer or cooler requests (IncreaseColorTemperature, DecreaseColorTemperature) are not converted: work out the new brightness or colour temperature in your flow and send it as an out of band update. Google's fan speeds ("S1" to "S10") must also be turned into numbers before they can be used as ``rangeValue`` state.
* Commands with no state, such as Activate (scenes) and ChangeChannel, make the state node warn about an unexpected command; playback commands are dropped quietly. Filter these out before the state node.
* Do not copy msg.command into your own state messages: the state node warns about a command it does not expect.

.. warning:: If you disable "Auto Acknowledge", messages from the "alexa-smart-home-v3" node carry msg.acknowledge set to ``false``. Set it to ``true`` once the command has worked, before the message reaches the state node, or the state from that command is not reported.

The state node waits about a second before sending an update, and may drop a waiting update when the next one has the same state elements. An out of band update identical to the previous one is dropped, unless it holds ``percentageDelta``, ``targetSetpointDelta`` or ``volumeDelta``. Because of this, quick repeated adjustments can be lost: where you can, report the resulting value (such as ``volume``) rather than a delta. The service also drops a ``power`` or ``temperature`` update that matches the state it already has.

Invalid or incomplete updates may be dropped, sometimes without a warning. Check the Node-RED debug sidebar for warnings, and check the payload format and msg.acknowledge.

State Payload Reference
#######################
Where "||" is listed this implies "OR" - do not include this in your state responses, they will be dropped::

    msg {
        acknowledge: true,
        payload {
            state {
                "brightness": 0-100,
                "colorBrightness": 0-1,
                "colorHue": 0-360,
                "colorSaturation": 0-1,
                "colorTemperature": 0-10000,
                "contact" : "DETECTED" || "NOT_DETECTED",
                "input": string,
                "lock": "LOCKED" || "UNLOCKED",
                "motion" : "DETECTED" || "NOT_DETECTED",
                "mute" : "ON" || "OFF",
                "percentage": 0-100,
                "percentageDelta": -100-100,
                "power": "ON" || "OFF",
                "rangeValue" : number,
                "rangeValueDelta" : number,
                "temperature": number,
                "thermostatMode": string,
                "thermostatSetPoint" : number,
                "targetSetpointDelta": number,
                "volume": number,
                "volumeDelta": number
            }
        }
    }

Notes on the elements:

* ``colorHue``, ``colorSaturation`` and ``colorBrightness`` go together. Send either colour or ``colorTemperature`` in one update, not both: a colour update replaces the colour temperature, and the other way round.
* ``input`` is one of the values in :ref:`Default Node Outputs <node-outputs>`, such as ``HDMI1``.
* ``thermostatMode`` is one of the device's modes in upper case, such as ``HEAT`` or ``COOL``.
* ``temperature`` and ``thermostatSetPoint`` use the scale set for the device. Google reads them as degrees Celsius, see :ref:`Supported Capabilities <capabilities>`.
* ``rangeValue`` is 0 to 100 for blinds and 0 to 10 for other devices. Google knows fan speeds 1 to 10 only, so if the device has the Power interface, report a fan that is off through ``power`` rather than a ``rangeValue`` of 0.
* The ``...Delta`` elements change the stored value by the amount given, so the service needs a stored value first.
