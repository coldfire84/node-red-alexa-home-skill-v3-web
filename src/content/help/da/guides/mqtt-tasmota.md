---
title: MQTT-enheder og Tasmota
summary: Kør en lille MQTT-broker derhjemme til enheder med Tasmota-firmware.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Mange opskrifter i denne hjælp taler med enheder, der kører [Tasmota](https://tasmota.github.io/docs/)-firmware, via MQTT. Det samme virker til [ESPHome](https://esphome.io/) og til firmware, du selv skriver. MQTT kræver en broker på dit hjemmenetværk: et lille program, som både enhederne og Node-RED forbinder sig til.

```warning
Dine enheder forbinder sig til din egen broker, aldrig til denne tjeneste. Kun Node-RED-noderne forbinder sig til denne tjeneste, og de klarer den forbindelse for dig. Læg ikke din kontos adgangskode på en enhed.
```

## En broker {#broker}

[Mosquitto](https://mosquitto.org/) er et populært valg. Den kører på en lille computer, der altid er tændt, i Docker eller som tilføjelse i Home Assistant. Følg dens egen installationsvejledning, og:

- kræv brugernavn og adgangskode (sæt `allow_anonymous false`),
- giv hver enhed sit eget brugernavn, så du kan fjerne én uden at påvirke de andre,
- hold den på dit hjemmenetværk: videresend ikke dens port fra internettet.

For at forhindre, at én enhed læser eller ændrer en andens topics, kan du tilføje en ACL-fil (`acl_file` i `mosquitto.conf`, se [Mosquitto-dokumentationen](https://mosquitto.org/man/mosquitto-conf-5.html)). Giv Node-RED alle topics og hver enhed kun dens egne:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto læser filen, når den starter, eller når den bliver bedt om at genindlæse.

## Tasmota {#tasmota}

Åbn **Configuration** og derefter **MQTT** på hver enheds webside i Tasmota, og indtast din brokers adresse, enhedens brugernavn og adgangskode og et topic som `kitchen-plug`. Tasmota lytter derefter på `cmnd/kitchen-plug/...` og melder på `stat/kitchen-plug/...` og `tele/kitchen-plug/...`. Se [Tasmotas MQTT-dokumentation](https://tasmota.github.io/docs/MQTT/).

## I Node-RED {#node-red}

Tilføj din broker én gang i en hvilken som helst **mqtt in**- eller **mqtt out**-node (blyantknappen ved siden af **Server**). Opskrifterne bruger en broker, der hedder *Local MQTT broker*, på `localhost`: ret den til din egen.

## ESPHome og din egen firmware {#other-firmware}

ESPHome har en [MQTT-komponent](https://esphome.io/components/mqtt.html): giv den din brokers adresse og et brugernavn, så udgiver den hver entitets status og lytter efter kommandoer på topics under enhedens navn. Til din egen firmware vælger du et kommando-topic og et status-topic pr. enhed. I Node-RED har flowet samme opbygning som Tasmota-opskrifterne: en funktion gør hver kommando til en MQTT-besked, og en **mqtt in**-node sender enhedens status tilbage.

## Zigbee2MQTT og Home Assistant {#more}

- Zigbee-enheder via Zigbee2MQTT: se [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Enheder, du allerede styrer i Home Assistant: se [Home Assistant](/help/guides/home-assistant).
