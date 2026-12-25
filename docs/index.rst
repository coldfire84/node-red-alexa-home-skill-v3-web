.. toctree::
    :hidden:

    self
    getting-started.rst
    capabilities.rst
    example-flows.rst
    node-outputs.rst
    state-reporting.rst
    troubleshooting.rst

************
Introduction
************
Node-RED Smart Home Control brings voice control to your Node-RED flows, using Amazon Alexa and/ or Google Assistant. You define your devices on the service, link your Amazon and/ or Google account, and use the Node-RED nodes to receive commands and report state.

You can support the ongoing development and hosting costs of this service via PayPal or alternatively through the `GitHub Sponsors programme <https://github.com/coldfire84>`_.

.. image:: _static/images/btn_donate_LG.gif
   :target: https://www.paypal.com/cgi-bin/webscr?cmd=_donations&business=A2F2KF4GKKXT6&currency_code=GBP&source=url

.. warning:: Node-RED Smart Home Control is an open source, free to use service. There is no warranty or support, implied or otherwise and the creators and contributors of this service and/ or related website are not responsible for any issues arising from its use, including loss or damage relating to equipment, property, injury or life. You consume this service at your own risk.

Key Features
############
* Amazon Alexa and Google Assistant support, either enabled individually or in parallel.
* A large range of device types, including lights, smart plugs and switches, blinds, fans, locks, thermostats, speakers, TVs and sensors. See :ref:`Supported Capabilities <capabilities>`.
* "Out of band" state updates (from physical or other automated device interactions), so the Alexa and Google Home apps can show the current state of devices that support it.
* The service tells your linked assistants about devices you add, change or delete.

Regional Restrictions
#####################
.. tip:: Alexa features vary by region and language. Amazon publishes them on its `list of interfaces <https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html>`_ page.
