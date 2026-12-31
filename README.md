# Node-RED Smart Home Control

Control your own devices with Alexa and Google Home through Node-RED.

This repository is the web service behind [red.cb-net.co.uk](https://red.cb-net.co.uk). It holds your account and your device list, answers Alexa and Google, and passes each command to your Node-RED. Node-RED connects through the [add-in](https://github.com/coldfire84/node-red-contrib-alexa-home-skill-v3) (`node-red-contrib-alexa-smart-home` on npm).

## How it works

1. You say "Alexa, turn on the lamp" or "Hey Google, turn on the lamp".
2. Alexa or Google sends the command to the service.
3. The service passes it to your Node-RED over a TLS connection.
4. Your flow receives `msg.command` and `msg.payload` and controls the device.
5. Your flow can report the device's new state, so the Alexa and Google Home apps show it.

You describe your devices on the website, so Alexa and Google know what each one can do. Node-RED decides what actually happens.

## Get started

1. [Create an account](https://red.cb-net.co.uk/help/start/account).
2. [Add your first device](https://red.cb-net.co.uk/help/start/first-device).
3. [Install the Node-RED nodes](https://red.cb-net.co.uk/help/start/install-nodes) and sign in with your account.
4. Link [Alexa](https://red.cb-net.co.uk/help/start/connect-alexa), [Google Home](https://red.cb-net.co.uk/help/start/connect-google), or both. Search for **Node-RED Smart Home Control** in the Alexa app or the Google Home app.

[How it works](https://red.cb-net.co.uk/help/start/how-it-works) explains each step. After that:

- [Device types](https://red.cb-net.co.uk/help/devices/types) lists what each type of device supports.
- [Recipes](https://red.cb-net.co.uk/help/recipes) are flows for lights, plugs, thermostats, blinds, locks and sensors.
- [Troubleshooting](https://red.cb-net.co.uk/help/troubleshoot) covers missing devices, slow commands and account linking.
- The [Privacy Policy](https://red.cb-net.co.uk/privacy) says what the service stores and for how long.

## Getting help

Search the [help](https://red.cb-net.co.uk/help) first. For a problem with the service, open an [issue](https://github.com/coldfire84/node-red-alexa-home-skill-v3-web/issues). For a problem with the Node-RED nodes, use the [add-in's issues](https://github.com/coldfire84/node-red-contrib-alexa-home-skill-v3/issues).

## Security

Please do not report a security problem in a public issue. Email support@cb-net.co.uk instead.

## In this repository

| Path | What it is |
| --- | --- |
| `src/` | The web app: Node.js and Express, with MongoDB, Redis and an MQTT broker. |
| `src/routes/` | Pages, the Alexa and Google endpoints, and the Admin pages. |
| `src/services/` | Device rules, state, account linking, email and scheduled tasks. |
| `src/content/help/` | The help articles, one folder per language. |
| `src/locales/` | Site messages, one file per language. |
| `src/config/` | Settings, feature flags and the add-in release list. |
| `test/` | Tests. |
| `docs/decisions/` | Records of design decisions. |
| `docs/operations/` | How each feature runs and how to operate it. |

[CHANGELOG.md](CHANGELOG.md) lists the changes in each release.

## Contributing

Bug reports and pull requests are welcome. To run the tests:

```
npm ci
npm test
```

`npm test` starts the app with MongoDB in memory and the broker, Redis and email replaced by stubs, so it needs nothing else running. `npm run test:broker` checks the broker's permissions against a real broker in Docker. `npm run test:prod-mongo` runs the suite against a MongoDB container of a chosen version and feature compatibility (set `PROD_MONGO_VERSION` and `PROD_MONGO_FCV` to match the server you deploy to; `DOCKER=podman` works too), with access control on, then the app-user checks (`test/app-user`) as a user with only readWrite on users, the narrowest role the app needs.

Translations are welcome too. [docs/translation.md](docs/translation.md) explains where the text is and how to translate it.

## Licence

Apache License 2.0. See [LICENSE](LICENSE).
