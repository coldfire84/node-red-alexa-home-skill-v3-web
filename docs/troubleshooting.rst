.. _troubleshooting:

***************
Troubleshooting
***************
When something isn't working as expected you have a few things you can check.

Add a Node-RED Debug Node
#########################
Add a debug node after any "alexa-smart-home-v3" node, you can then verify that the command output is being received when you issue a voice command, or interact with a device using the Alexa/ Google Home applications. Ensure you configure the debug node to "output complete msg object."

.. image:: _static/images/debug.png
    :alt: Screenshot of debug node, linked to Node-RED Smart Home Control flow

You should see output as described :ref:`here <node-outputs>`.

If the node shows a "Google Assistant command unsupported!" warning, the command is one the current Node-RED nodes do not pass to flows, see :ref:`Supported Capabilities <capabilities>`.

Review the Node-RED Debug Console
#################################
Your next port of call is the built-in Node-RED debug sidebar, available in the web-interface.

The state node and Node-RED Smart Home Control may show warnings there for state updates that are invalid or in the wrong format. If an update seems to go missing without a warning, also check its payload format and msg.acknowledge. You will also be warned if your account is subject to :ref:`throttling <troubleshooting-throttling>`.

.. image:: _static/images/warning.png
    :alt: Screenshot of warning message in Node-RED debug console

Check Your Devices
##################
Open **My Devices** from the **Account** menu. A device with a **Needs review** chip was saved before the current checks were introduced: click the chip to see its issues in the device's form. A device with no usable name is not sent to Alexa until it is fixed.

Once your account is linked, the service tells your linked assistants about devices you add, change or delete, normally within a few seconds. Only the devices and interfaces each assistant supports appear in its app. Linking or relinking the Alexa skill also sends Alexa your devices. If a device is still missing or out of date in the Alexa app, check My Devices for a **Needs review** chip, correct any issues, then edit the device and save it again to request an update.

Check Local MQTT Service
########################
.. tip:: This is environment-specific. Most users will have a local MQTT service they have set up to act as a hub for their assisted/ smart homes.

If your environment contains a local MQTT server, such as Mosquitto, please ensure this is up and running - if down then device control will likely fail.

Check MQTT Messages
###################
If you're not seeing any errors in the Node-RED debug console you can use "mosquitto_sub" to check for account-specific MQTT messages. This will enable you to confirm that the Node-RED Smart Home Control service is receiving your commands, and that they are available to your Node-RED instance::

    mosquitto_sub -h mq-red.cb-net.co.uk -p 8883 --capath /etc/ssl/certs -t '#' -v -u '<username>' -P '<password>' --id 'test-<username>'

Use your Node-RED Smart Home Control username and password. The Node-RED nodes connect the same way, over TLS to port 8883 of the MQTT Hostname, and use port 443 (HTTPS) of the Web API Hostname to list your devices. If port 8883 cannot be reached, version 0.4.68 of the nodes also tries port 1883 without encryption. To keep the connection encrypted, allow outbound port 8883 and block outbound port 1883 to the MQTT Hostname.

If, after issuing a command via the Alexa or Google Home applications or, after using a voice command you see no output you should:

* Change your password (**My Account**, then **Change Password**) and enter the new password in your Node-RED account configuration. Changing it sets the same password for the web site and the MQTT service.

.. note:: You'll only see messages for your account, the service uses Access Control Lists (ACLs) to filter MQTT messages.

Check your Credentials
######################
Getting 401 errors in Node-RED/ unable to authenticate to the MQTT server? It's worth checking your credentials.

Browse to the `Devices API <https://red.cb-net.co.uk/api/v1/devices>`_ and authenticate using your username and password, you should get a page full of text containing information about your defined devices.

If you're unable to browse this API/ you get a 401 error `reset your password <https://red.cb-net.co.uk/lost-password>`_.

Review Node-RED Console Log
###########################
A more "involved" approach is to look at the Node-RED console logs. The service related nodes output significant information to the console log, including their version. If you end up raising an issue on GitHub, include the relevant lines from here and from the commands/ views above, but first remove passwords, tokens, your username, device names and IDs, command and state values you consider private, and anything else private: GitHub issues are public.

For Docker-deployed instances, this is as simple as executing the command (container name dependent)::

    sudo docker logs -f <container_name>

Re-link Your Account
####################
If you are still struggling to get the service working it is definitely worth un-linking/ disabling the service. Issues this may fix include:

* Devices not appearing in the Alexa or Google Home app
* Commands to existing devices not working

This is a three step process:

1. Use the Alexa/ Google Home smart assistant application to disable the service.
2. Open **My Account** from the **Account** menu and click **Delete Tokens**.
3. Re-link your account via the Alexa/ Google Home smart assistant application.

.. tip:: Don't skip the "Delete Tokens" step, you're likely to continue having issues unless you complete this step.

Still Stuck?
############
Check out the `GitHub repository <https://github.com/coldfire84/node-red-alexa-home-skill-v3-web>`_ for this project where you can raise questions, bugs and feature requests.

There is also a `Slack Workspace <https://join.slack.com/t/cb-net/shared_invite/enQtODc1ODgzNzkxNTM3LTYwZGZmNjAxZWZmYTU4ZDllOGM3OTMxMzI4NzRlZmUzZmQ4NDljZWZiOTIwNTYzYjJmZjVlYzhhYWFiNThlMDA>`_ where you can discuss issues with other users.

.. warning:: Node-RED Smart Home Control is an open source, free to use service. There is no warranty or support, implied or otherwise and the creators and contributors of this service and/ or related website are not responsible for any issues arising from its use, including loss or damage relating to equipment, property, injury or life. You consume this service at your own risk.

.. _troubleshooting-throttling:

Throttling?
###########
Yes, throttling. In order to limit potential costs and ensure a good service experience for users across Node-RED Smart Home Control, rate limits are in place. In day-to-day usage you are extremely unlikely to reach them, however during testing you may trigger a limit against your account/ a specific device.

The main limits for assistant requests, each over a one-hour window:

* Alexa state requests (for example viewing a device in the Alexa app): 250 per device. Once exceeded you will be unable to request state data on that device until the window ends, and the service tries to show a warning in the Node-RED debug sidebar.
* Google Assistant requests (commands and state queries): 1,000 per account.
* Linking the Alexa skill to your account: 20 per account.

Commands do not count towards the Alexa state limit. Sign-in, registration, other web pages and repeated failed sign-ins from assistant services also have limits per address, to protect against abuse.

.. note:: These limits are subject to change at any time, without warning.
