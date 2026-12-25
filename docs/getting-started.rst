.. _getting-started:

***************
Getting Started
***************
.. warning:: Do not try and connect your Node-RED instance to the service before you have verified your account.

Before you can use this service with Alexa or Google Home you need to:

1. Create an account via `https://red.cb-net.co.uk/new-user <https://red.cb-net.co.uk/new-user>`_ (Register in the site's menu).
2. Verify your account, using the email sent following account creation.
3. Define one or more devices, see `Define Your Devices`_.
4. Link your Amazon and/ or Google account with the service, see `Account Linking`_.
5. Install the Node-RED nodes.
6. Set up Node-RED flows using your devices.

You may also need a local MQTT service, to act as a hub for your devices. If so, follow the instructions under `Install Local MQTT Service`_.

A `Raspberry Pi <https://www.raspberrypi.org/>`_ is the ideal "work horse" for both Node-RED and MQTT server workloads (within reason!).

.. tip:: If you get stuck, don't forget to review the :ref:`troubleshooting section <troubleshooting>`.

.. note:: Looking to migrate from another service? See `Migrating from Another Service`_.

Define Your Devices
###################
Log in, then open **My Devices** from the **Account** menu at the top of the page and click **Add Device**. For each device you set:

* **Name**: what you say to Alexa or Google, see `Device Names`_.
* **Description**: required, up to 128 characters. Alexa shows it in its app.
* **Google Room Hint** (optional): the room Google should suggest for the device.
* **Device Type** and **Interfaces**: what the device is and what it can do. See :ref:`Supported Capabilities <capabilities>` for what each assistant supports.
* Thermostat modes, temperature or colour temperature range and temperature scale, for the interfaces that need them.
* **Google Home 2FA** (optional): ask for a PIN before Google runs a command on the device.
* **State Reporting**: turn on **Report State** if you will send state updates from Node-RED, see :ref:`State Reporting <capabilities-state>`.

Once your Amazon and/ or Google account is linked, the service tells your linked assistants about devices you add, change or delete, normally within a few seconds. Only the devices and interfaces each assistant supports appear in its app. If a device does not appear in the Alexa app, edit it in My Devices and save it again.

A device saved before the current checks were introduced may show a **Needs review** chip in the device list. Click it to open the device's form at its list of issues. Most such devices keep working, but some issues (such as a name Alexa cannot accept) keep the device out of Alexa until you correct them.

.. note:: Alexa accepts at most 300 devices per account. Devices beyond that are not sent to Alexa.

Device Names
************
A device's name is what you say to Alexa or Google, so it can contain letters and numbers (in any language), spaces and apostrophes, up to 128 characters. For example "Kid's Room Light" is fine, "Light #2" is not.

.. note:: Amazon asks for names made of letters, numbers and spaces only, with no punctuation (see Amazon's `Alexa.Discovery objects <https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-discovery-objects.html>`_ page). This service allows apostrophes as an exception, both ' and ’, because possessive names have worked with Alexa for years. Google sets no character rules for device names, but truncates names longer than 60 characters (Unicode code points). Other punctuation is refused when you add a device or change its name; a device saved earlier with other punctuation keeps working, and the devices page suggests a new name.

Account Linking
###############

Link your Amazon Account
************************
.. note:: Alexa features vary by region and language. Amazon publishes them on its `list of interfaces <https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html>`_ page.

To link your Amazon account:

1. Open the Alexa app on your mobile device.
2. Open **More**, then **Skills & Games**.
3. Search for "Node-RED Smart Home Control" and open the skill.
4. Tap **Enable to Use** and sign in with your Node-RED Smart Home Control username and password.

Link your Google Account
************************
.. warning:: If your locale is **not** English **or** German you currently have to request extension of the service to your Google account. Please contact `node-red@cb-net.co.uk <mailto:node-red@cb-net.co.uk>`_ for access. Once granted access, look for "[test] Node-RED Smart Home Control" in the steps below.

To link your Google account:

1. Open the Google Home app.
2. Tap **Add** (+) and choose to link a **Works with Google** service.
3. Search for "Node-RED Smart Home Control" (German locale: "Node-RED Smart Home-Steuerung") and select it.
4. Sign in with your Node-RED Smart Home Control username and password.

.. image:: _static/images/account-linking-google.png
    :alt: Screenshot of the service's sign-in page shown during Google account linking

.. note:: Not all device types and interfaces are supported by Google Home; the device form marks the device types each assistant supports. You do not need separate devices for Alexa and Google: the service gives Google only the interfaces it supports. See :ref:`Supported Capabilities <capabilities>`.

Install Local MQTT Service
##########################
.. tip:: If you're looking to use MQTT-connected devices, running firmware such as `Tasmota <https://tasmota.github.io/docs/>`_, you're going to need a local MQTT service to act as a "hub." The instructions below outline how to install Mosquitto and configure it to act as an **internal** broker for your devices. You must ensure that the MQTT server you deploy is accessible from the network where your IoT/ MQTT enabled devices reside.

.. warning:: If you're only using HTTP-controlled, or other non-MQTT devices then you can skip this step.

.. warning:: This Mosquitto setup accepts unencrypted connections from your network. Keep it on a trusted home network and do not forward its port from the internet. To limit it to one network interface, publish the port on that interface's address only (for example ``-p 192.168.1.10:1883:1883``).

First, install Docker using the instructions on the `Docker website <https://docs.docker.com/engine/install/>`_ (Docker Engine runs on a Raspberry Pi too).

Now prepare configuration and persistent storage for the Mosquitto container::

	sudo mkdir -p /var/docker/mosquitto/config /var/docker/mosquitto/data /var/docker/mosquitto/log

Create the configuration file /var/docker/mosquitto/config/mosquitto.conf with your preferred text editor. File contents should be as below::

	# Listen on all interfaces, port 1883
	listener 1883

	# Require a username and password
	allow_anonymous false
	password_file /mosquitto/config/pwfile

	# Keep retained messages across restarts
	persistence true
	persistence_location /mosquitto/data/

	# Logging
	log_dest file /mosquitto/log/mosquitto.log
	log_dest stdout
	log_timestamp true
	log_timestamp_format %Y-%m-%dT%H:%M:%S

Create the password file with your first user, replacing 'plug-lounge' with your own username (you are asked for the password)::

	sudo docker run --rm -it -v /var/docker/mosquitto/config:/mosquitto/config eclipse-mosquitto:2 \
	mosquitto_passwd -c /mosquitto/config/pwfile 'plug-lounge'

Make the files belong to the Mosquitto user in the container, then create and start the container::

	sudo chown -R 1883:1883 /var/docker/mosquitto/config /var/docker/mosquitto/data /var/docker/mosquitto/log

	sudo docker run -d --name mosquitto \
	-p 1883:1883 \
	-v /var/docker/mosquitto/config:/mosquitto/config \
	-v /var/docker/mosquitto/data:/mosquitto/data \
	-v /var/docker/mosquitto/log:/mosquitto/log \
	--restart=always \
	--log-opt max-size=10m \
	--log-opt max-file=5 \
	eclipse-mosquitto:2

Create further users on a **per-device** basis (that way you can remove one device's access without affecting the others; to stop devices reading each other's topics you would also need an ACL file, see the `mosquitto.conf documentation <https://mosquitto.org/man/mosquitto-conf-5.html>`_), using a different username for each (replace 'plug-kitchen'), then tell Mosquitto to reload its password file::

	sudo docker exec -it -u 1883 mosquitto mosquitto_passwd /mosquitto/config/pwfile 'plug-kitchen'
	sudo docker kill --signal=HUP mosquitto

.. tip:: If you are using Tasmota, the usernames and passwords you define in the steps above are what you enter in the device's MQTT configuration, as outlined in the `Tasmota MQTT documentation <https://tasmota.github.io/docs/MQTT/>`_.

Install Node-RED
################
If you don't already have Node-RED running in your environment, the official Docker image is a good choice: see `Running under Docker <https://nodered.org/docs/getting-started/docker>`_ on the Node-RED website.

.. warning:: This Node-RED setup is reachable from your network without encryption or a password. Keep it on a trusted home network, do not forward its port from the internet, and protect the editor with a password as described in `Securing Node-RED <https://nodered.org/docs/user-guide/runtime/securing-node-red>`_. To limit it to one network interface, publish the port on that interface's address only (for example ``-p 192.168.1.10:1880:1880``).

Install Docker using the instructions on the `Docker website <https://docs.docker.com/engine/install/>`_, then create and start the Node-RED container::

	# Create a Docker volume for persistent data/ config
	sudo docker volume create nodered-data

	# Create and start the Node-RED container
	sudo docker run -d --name nodered \
	-p 1880:1880 \
	-v nodered-data:/data \
	-e TZ=Europe/London \
	--restart=always \
	--log-opt max-size=10m \
	--log-opt max-file=5 \
	nodered/node-red

You now have Node-RED running in your environment, browse to http://<hostname_or_IP>:1880 in order to install nodes and configure your flows.

Install Node-RED Nodes
######################
Install the Node-RED nodes by either:

* Using the palette (Manage palette, Install tab), look for ``node-red-contrib-alexa-smart-home``

.. image:: _static/images/install-nodes.gif
    :alt: Animation that shows steps for installing nodes via the Node-RED palette

* Using the command ``npm install node-red-contrib-alexa-smart-home`` in your Node-RED user directory (usually ~/.node-red, or /data inside the Node-RED Docker container), then restarting Node-RED. With Docker, the palette is the simpler choice.

The current version of the nodes is 0.4.68. It has been tested to load and deploy (account, command, state and response nodes) on Node-RED 5.0.12 with Node.js 24.24.

Node-RED Configuration
######################
.. warning:: You must verify your account (via email sent on account creation) in order for the Node-RED nodes to connect.

Once the Node-RED nodes are installed you'll need to configure your account settings: drag a new "alexa-smart-home-v3" node onto the canvas and double click it.

Click the edit button to define a new account:

.. image:: _static/images/account-config-initial.png
    :alt: Screenshot of initial account configuration.

Enter your Node-RED Smart Home Control username and password and click 'Add' to save the account details.

.. image:: _static/images/account-config-details.png
    :alt: Screenshot of username/ password configuration.

.. tip:: Leave the "MQTT Hostname" and "Web API Hostname" fields at their defaults.

You can also select a Context Store for the nodes to use: this must be a memory-based context store.

.. image:: _static/images/context-store.png
    :alt: Screenshot of the Context Store setting.

Choose the device for the node from the Device list. If you have just added a device in My Devices, click the refresh button next to the list to see it.

You can now start to build flows using the concept and example flows in this documentation for inspiration.

.. warning:: You only need to define your account configuration once, re-use this configuration across all of your flows.

Concept Flows
#############

Start Simple
************
If you are planning to use voice control **only**, and you are not concerned about state visibility in the Alexa/ Google Home Apps, you only need:

* An "alexa-smart-home-v3" node (set to `Auto Acknowledge`_)
* A receiving node for commands, such as MQTT out/ publishing that enables you to interact with the device itself

.. image:: _static/images/basic-flow.png
    :alt: Screenshot of basic concept flow example

.. note:: Any device you choose to use this simple flow with must be configured with "Report State" **disabled**. See `Add State`_ if you want to benefit from state information in your Smart Assistant application(s).

You may also require a standard Node-RED function node (with your own code) to "format" command output appropriately for your chosen endpoint - examples include HTTP request, MQTT out, Yamaha AVR nodes that will likely require a specific msg format.

This basic flow is a great starting point for first-time users. You can then progress to extend the flow to enable state updates, out-of-band state updates or to perform other functions as outlined in later examples.

.. warning:: You should only include a single "alexa-smart-home-v3" and single "alexa-smart-home-v3-state" node per device.

Add State
*********
.. tip:: Not all capabilities support state, see :ref:`here <capabilities-state>`.

Now you have basic voice commands working, let's add state updates to your flow. Turn on "Report State" for the device in My Devices.

If you only plan on interacting with the device using the Alexa or Google Home app, or voice assistants you can simply take state from the "alexa-smart-home-v3" node and feed it straight into the "alexa-smart-home-v3-state" node. A few commands need extra handling first, see :ref:`Expected State Payload <state-payload>`.

.. image:: _static/images/basic-flow-state.png
    :alt: Screenshot of concept flow with basic state updates

If, however, you will physically interact with the device, or it has a timer function or there are any other means for you to change its state, you will need to ensure you are sending "out of band" state updates (where the changes in state have not come from activity within the service itself) to the Node-RED Smart Home Control service.

.. image:: _static/images/concept-oob-state.PNG
    :alt: Screenshot of concept flow with out-of-band state updates

In the example above you can see a function node that has been created to intercept MQTT messages for the device and "translate" them to the required format to send back to Node-RED Smart Home Control. Example function code, for a wi-fi light switch running Tasmota firmware is shown below::

    var tokens = msg.topic.split("/");
    var device = tokens[1];
    var element = tokens[2]
    var state = msg.payload;

    // MQTT POWER State
    if (element == 'POWER') {
        return { "payload" : { "state" : { "power" : state } }, "acknowledge" : true };
    }

.. warning:: When both an "alexa-smart-home-v3" and "alexa-smart-home-v3-state" node are used in a flow you must ensure that these nodes are configured for the same device.

Auto Acknowledge
****************
By default, when you add an "alexa-smart-home-v3" node to a flow it is configured for "Auto Acknowledge," this means that a response is sent back to Node-RED Smart Home Control confirming that the command has been received, and it is **assumed** that the command was successful. This may not be desirable, depending upon the criticality of the command you have issued.

It is possible to disable "Auto Acknowledge" and use your own logic to establish whether the command was successful, before setting ``msg.acknowledge`` to ``true`` or ``false`` and sending the message to an "alexa-smart-home-v3-resp" node. Note that you must send the **original** message, as output from the "alexa-smart-home-v3" node, modified to include msg.acknowledge. The response must reach the service within 2 seconds of the command, otherwise Alexa or Google is told the command timed out or failed.

.. image:: _static/images/concept-response.png
    :alt: Screenshot of concept flow with response node

.. warning:: This is the most advanced flow type, the majority of scenarios do not warrant/ require this level of complexity - it's just available should you want it!

Migrating from Another Service
##############################
The Node-RED nodes from other services such as `https://alexa-node-red.bm.hardill.me.uk/ <https://alexa-node-red.bm.hardill.me.uk/>`_ and this service can co-exist, but your existing flows will need to be modified if you want them to use this service's devices.

You are able to test new flows, using the nodes associated with this service alongside another service, prior to moving your devices.

A typical migration path would look like:

1. Follow initial setup instructions, as per `Getting Started`_.
2. Redefine your devices via `https://red.cb-net.co.uk/devices <https://red.cb-net.co.uk/devices>`_ - you'll need different names if co-existing with another service.
3. Review :ref:`Default Node Outputs <node-outputs>` - namely response nodes use msg.acknowledge rather than msg.payload, and state nodes need function nodes to handle input from outside of the pre-defined nodes.
4. Replace the other service's nodes with this service's nodes, then remove the devices from the other service and the Alexa app.

.. note:: These services do not share any data, therefore you must create a new account on this service and define your devices.
