.. _node-outputs:

********************
Default Node Outputs
********************
Outputs are consistent across Alexa and Google Home issued commands where both assistants support a command, so the same flow can handle both. msg.command names the command and msg.payload holds its value. There are a few differences:

* Messages for Alexa commands include msg.extraInfo (any extra data stored with the device, usually empty). Messages for Google commands have msg.params instead, holding Google's own command parameters.
* Some commands come from one assistant only. They are marked below.
* The nodes (node-red-contrib-alexa-smart-home 0.4.68) do not pass on Google channel changes, input changes, mute or relative brightness changes; see :ref:`Supported Capabilities <capabilities>`.

Keep msg._messageId, msg._endpointId and msg._confId on the message if you send it on to an "alexa-smart-home-v3-resp" node: the response node needs them.

General Capabilities/ Traits
############################

Percentage Control
******************
Percentage commands come from Alexa only. Adjust percentage command output, used when reducing/ increasing percentage (either by a specific amount or stating "increase"/ "decrease")::

    msg : {
        topic: ""
        name: "Test Fan"
        _messageId: "ffa95808-dc09-4c50-a242-d166acb05d1b"
        _endpointId: "104"
        _confId: "bfd0fcf4.bc90e"
        command: "AdjustPercentage"
        extraInfo: object
        payload: 25
        acknowledge: true
        _msgid: "68eadf30.4f1a4"
    }

.. tip:: msg.payload will be a +/- numerical value to be used in adjustment

Set percentage command output, used when specifying a percentage, such as 25%::

    msg : {
        topic: ""
        name: "Test Fan"
        _messageId: "6851dbbf-e826-41f9-89ee-7cd4c9699a17"
        _endpointId: "104"
        _confId: "bfd0fcf4.bc90e"
        command: "SetPercentage"
        extraInfo: object
        payload: 25
        acknowledge: true
        _msgid: "a9433270.f9ea8"
    }

.. tip:: msg.payload will be a numerical value for specific percentage

Power Control
*************
Turn on command output (msg.command is "TurnOff" for "turn off" commands)::

    msg : {
        topic: ""
        name: "Study Light"
        _messageId: "0791c4b3-c874-4192-a5ac-4c4b643c36ab"
        _endpointId: "17"
        _confId: "bfd0fcf4.bc90e"
        command: "TurnOn"
        extraInfo: object
        payload: "ON"
        acknowledge: true
        _msgid: "c94c43fa.41d31"
    }

.. tip:: msg.payload will be a string, either "ON" or "OFF"

Scene Control
*************
On scene activation::

    msg : {
        topic: ""
        name: "Movie Night"
        _messageId: "3b6f7aa1-38c3-45a4-a94d-96e488c6d5ad"
        _endpointId: "7"
        _confId: "bfd0fcf4.bc90e"
        command: "Activate"
        extraInfo: object
        payload: "ON"
        acknowledge: true
        _msgid: "c3f50a98.9e0b08"
    }

.. tip:: msg.payload will be a string, and will always be "ON"

Range Control
*************
Used by blinds (0 is closed, 100 is open) and by fans and other devices with a range (0 to 10). Set range command output, used when specifying a value or asking to open or close a blind::

    msg : {
        topic: ""
        name: "Kitchen Blind"
        _messageId: "2f0d6a43-6a51-4f3e-9b8e-4a1f6c3b7d21"
        _endpointId: "42"
        _confId: "bfd0fcf4.bc90e"
        command: "SetRangeValue"
        extraInfo: object
        payload: 100
        acknowledge: true
        _msgid: "5c1e2a7b.9d3f4"
    }

.. tip:: msg.payload will be a number. With Google, a fan's speed arrives as a string from "S1" to "S10" (for example "S5"); convert it to a number before using it as state.

Adjust range command output (Alexa only), used when asking to raise or lower a blind or change a range by an amount::

    msg : {
        topic: ""
        name: "Kitchen Blind"
        _messageId: "8b7e4c2d-1f6a-4d3b-a9e5-3c2b1a0f9e8d"
        _endpointId: "42"
        _confId: "bfd0fcf4.bc90e"
        command: "AdjustRangeValue"
        extraInfo: object
        payload: -10
        acknowledge: true
        _msgid: "a17c3e9f.4b2d8"
    }

.. tip:: msg.payload will be a +/- numerical value to be used in adjustment

Light-Specific Capabilities/ Traits
###################################

Brightness Control
******************
Adjust Brightness command output (Alexa only), used when reducing/ increasing brightness (either by a specific amount or stating increase/ decrease)::

    msg : {
        topic: ""
        name: "Bedroom Light"
        _messageId: "8cbe1407-34f1-4eef-97c9-007b4b4edcfd"
        _endpointId: "29"
        _confId: "bfd0fcf4.bc90e"
        command: "AdjustBrightness"
        extraInfo: object
        payload: -25
        acknowledge: true
        _msgid: "87891d99.acdbb"
    }

.. tip:: msg.payload will be a +/- numerical value to be used in adjustment

Set brightness command output, used when specifying a percentage, such as 80%::

    msg : {
        topic: ""
        name: "Bedroom Light"
        _messageId: "9c289ee2-fd71-4222-ad55-8a894f70b319"
        _endpointId: "29"
        _confId: "bfd0fcf4.bc90e"
        command: "SetBrightness"
        extraInfo: object
        payload: 80
        acknowledge: true
        _msgid: "c484148c.0aa918"
    }

.. tip:: msg.payload will be a numerical value for specific percentage

Color Control
*************
Set colour command output, used when specifying a colour, such as green::

    msg : {
        topic: ""
        name: "Test Smartlight"
        _messageId: "245ae0ea-40cb-4a44-8618-fdea822de1bf"
        _endpointId: "99"
        _confId: "bfd0fcf4.bc90e"
        command: "SetColor"
        extraInfo: object
        payload: {
            "hue": 350.5,
            "saturation": 0.7138,
            "brightness": 0.6524
            }
        acknowledge: true
        _msgid: "334fa7b2.f8d148"
    }

.. tip:: msg.payload will be a JSON object containing hue, saturation and brightness values

Color Temperature Control
*************************
Set color temperature command output, used when specifying values either by name, or numerical value in Kelvin:

    -  warm \|\| warmwhite: 2200
    -  incandescent \|\| soft white: 2700
    -  white: 4000
    -  daylight \|\| daylight white:5500
    -  cool \|\| cool white: 7000

::

    msg : {
        topic: ""
        name: "Bedroom Light"
        _messageId: "d506edb8-29a4-4009-9882-b17fe18e982d"
        _endpointId: "99"
        _confId: "bfd0fcf4.bc90e"
        command: "SetColorTemperature"
        extraInfo: object
        payload: 2200
        acknowledge: true
        _msgid: "47f1c84f.65f138"
    }

.. tip:: msg.payload will be a numerical value, representing colour temperature in Kelvin

Increase/ decrease color temperature command output (Alexa only), used when asking for a light to be warmer or cooler. msg.command and msg.payload are both "IncreaseColorTemperature" (cooler) or "DecreaseColorTemperature" (warmer); your flow decides how far to change it::

    msg : {
        topic: ""
        name: "Bedroom Light"
        _messageId: "c1a7e5d3-9b2f-4e8a-b6d4-0f3e2a1c5b7d"
        _endpointId: "99"
        _confId: "bfd0fcf4.bc90e"
        command: "IncreaseColorTemperature"
        extraInfo: object
        payload: "IncreaseColorTemperature"
        acknowledge: true
        _msgid: "3e8d1f6a.c2b94"
    }

Lock-Specific Capabilities/ Traits
##################################
Lock/ unlock command output::

    msg : {
        topic: ""
        name: "Door Lock"
        _messageId: "5a15c0c4-1e05-4ca6-bf40-fca4393c2ec4"
        _endpointId: "128"
        _confId: "bfd0fcf4.bc90e"
        command: "Lock"
        extraInfo: object
        payload: "Lock"
        acknowledge: true
        _msgid: "7ce7f0e3.e96bd"
    }

.. tip:: msg.payload will be a string, either "Lock" or "Unlock"

Media-Specific Capabilities/ Traits
###################################

Channel Control
***************
Channel commands reach your flow from Alexa only (see above). Change channel command output, used when specifying a channel number, such as 101::

    msg : {
        topic: ""
        name: "Lounge TV"
        _messageId: "01843371-f3e1-429c-9a68-199b77ffe577"
        _endpointId: "11"
        _confId: "bfd0fcf4.bc90e"
        command: "ChangeChannel"
        extraInfo: object
        payload: "101"
        acknowledge: true
        _msgid: "bd3268f0.742d98"
    }

.. tip:: msg.payload will be a string holding the channel number, such as "101"

Command output, used when specifying a channel name, such as "BBC 1"::

    msg : {
        topic: ""
        name: "Lounge TV"
        _messageId: "c3f8fb2d-5882-491f-b0ce-7aa79eaad2fe"
        _endpointId: "11"
        _confId: "bfd0fcf4.bc90e"
        command: "ChangeChannel"
        extraInfo: object
        payload: "BBC 1"
        acknowledge: true
        _msgid: "db9cc171.e30de"
    }

.. tip:: msg.payload will be a string, representing the name of the channel requested

Input Control
*************
Input commands reach your flow from Alexa only (see above). Select input command output, used when specifying an input such as "HDMI 2"::

    msg : {
        topic: ""
        name: "Lounge TV"
        _messageId: "4e12b3dd-c5a0-457a-ad8b-db1799e10398"
        _endpointId: "11"
        _confId: "bfd0fcf4.bc90e"
        command: "SelectInput"
        extraInfo: object
        payload: "HDMI2"
        acknowledge: true
        _msgid: "74f61e13.34871"
    }

.. tip:: msg.payload will be a string, one of: HDMI1, HDMI2, HDMI3, HDMI4, phono, audio1, audio2 and chromecast. Alexa knows these inputs as HDMI 1 to HDMI 4, Phono, Aux 1, Aux 2 and Media Player; the service turns Alexa's name into the value shown here.

Playback Control
****************
Playback commands come from Alexa only. For playback control, msg.command changes, based upon the requested action (i.e. Play, Pause etc), and msg.payload is the same as msg.command::

    msg : {
        topic: ""
        name: "Lounge TV"
        _messageId: "f4379dcb-f431-4662-afdc-dc0452d313a0"
        _endpointId: "11"
        _confId: "bfd0fcf4.bc90e"
        command: "Play"
        extraInfo: object
        payload: "Play"
        acknowledge: true
        _msgid: "fda4a47c.e79c08"
    }

.. tip:: msg.payload will be a string, supported commands: Play, Pause, Stop, FastForward, Rewind, Next, Previous, StartOver

Volume Control
**************
.. tip:: There are two speaker interfaces: "Speaker (basic)", for a speaker that can only be turned up or down in steps, and "Speaker", which can also be set to a volume level.

Adjust volume command::

    msg : {
        topic: ""
        name: "Test Speaker"
        _messageId: "77c8161c-8935-446a-9087-2ee0b9b90cdc"
        _endpointId: "98"
        _confId: "bfd0fcf4.bc90e"
        command: "AdjustVolume"
        extraInfo: object
        payload: 10
        acknowledge: true
        _msgid: "9f95ad7e.c2574"
    }

.. tip:: msg.payload will be a +/- numerical value. For "Speaker (basic)" devices it is the number of steps. When you do not say an amount, Alexa chooses one (usually 10).

Set volume command, used to set to specific value/ percentage::

    msg : {
        topic: ""
        name: "Lounge TV"
        _messageId: "0bfd0aac-8dd1-4c8c-a341-9cfb14fa06d6"
        _endpointId: "11"
        _confId: "bfd0fcf4.bc90e"
        command: "SetVolume"
        extraInfo: object
        payload: 50
        acknowledge: true
        _msgid: "aa31e847.2da6e8"
    }

.. tip:: msg.payload will be a number from 0 to 100

.. warning:: "Speaker (basic)" volume cannot be set to a specific number.

Mute command (Alexa only)::

    msg : {
        topic: ""
        name: "Lounge TV"
        _messageId: "7fd278b4-1e9f-4195-9dc9-40e378a5f24b"
        _endpointId: "11"
        _confId: "bfd0fcf4.bc90e"
        command: "SetMute"
        extraInfo: object
        payload: "ON"
        acknowledge: true
        _msgid: "8fcd1348.907e1"
    }

.. tip:: msg.payload will be a string, either "ON" or "OFF"

Thermostat-Specific Capabilities/ Traits
########################################

Adjust Temperature
******************
Adjust the temperature through "lower," "raise," "turn up the heat" etc. commands (Alexa only)::

    msg : {
        topic: ""
        name: "Thermostat"
        _messageId: "3b618e03-f112-4e54-a291-62953467a1f3"
        _endpointId: "91"
        _confId: "bfd0fcf4.bc90e"
        command: "AdjustTargetTemperature"
        extraInfo: object
        payload: 1
        temperatureScale: "CELSIUS"
        acknowledge: true
        _msgid: "26950952.9183b6"
    }

.. tip:: msg.payload will be a +/- number, the amount to adjust the thermostat set point by (such as 1 or -1), in the scale given by msg.temperatureScale

Set Target Temperature
**********************
Set target temperature::

    msg : {
        topic: ""
        name: "Thermostat"
        _messageId: "67ebfd1b-dd16-4681-afb3-e0d0f3152865"
        _endpointId: "91"
        _confId: "bfd0fcf4.bc90e"
        command: "SetTargetTemperature"
        extraInfo: object
        payload: 22
        temperatureScale: "CELSIUS"
        acknowledge: true
        _msgid: "b8afdc95.b06fe"
    }

.. tip:: msg.payload will be a numerical value, representing desired/ target temperature. Alexa commands also include msg.temperatureScale ("CELSIUS" or "FAHRENHEIT"). Google commands are always in degrees Celsius, whatever scale the device is set to, and have no msg.temperatureScale.

Set Thermostat Mode
*******************
Available modes will depend upon device configuration within the Node-RED Smart Home Control service, as well as the physical device capabilities::

    msg : {
        topic: ""
        name: "Thermostat"
        _messageId: "7f5b0559-f015-4e75-9443-3feac8fe6ac5"
        _endpointId: "91"
        _confId: "bfd0fcf4.bc90e"
        command: "SetThermostatMode"
        extraInfo: object
        payload: "OFF"
        acknowledge: true
        _msgid: "6a879991.5d6d38"
    }

.. tip:: msg.payload will be an upper case string: AUTO, COOL, HEAT, ECO, OFF, or ON (Google only). For a device that passes the current checks, only the modes ticked for it are offered.