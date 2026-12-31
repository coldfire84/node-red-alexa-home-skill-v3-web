---
title: MQTT-enheter og Tasmota
summary: Kjør en liten MQTT-broker hjemme for enheter med Tasmota-fastvare.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Mange av oppskriftene i denne hjelpen snakker med enheter som kjører [Tasmota](https://tasmota.github.io/docs/)-fastvare, over MQTT. Det samme fungerer for [ESPHome](https://esphome.io/) og for fastvare du skriver selv. MQTT trenger en broker på hjemmenettverket ditt: et lite program som både enhetene og Node-RED kobler seg til.

```warning
Enhetene dine kobler seg til din egen broker, aldri til denne tjenesten. Bare Node-RED-nodene kobler seg til denne tjenesten, og de tar seg av den tilkoblingen for deg. Ikke legg kontopassordet ditt på en enhet.
```

## En broker {#broker}

[Mosquitto](https://mosquitto.org/) er et populært valg. Den kjører på en liten datamaskin som alltid er på, i Docker eller som tillegg i Home Assistant. Følg dens egen installasjonsveiledning, og:

- krev brukernavn og passord (sett `allow_anonymous false`),
- gi hver enhet sitt eget brukernavn, så du kan fjerne én uten å påvirke de andre,
- hold den på hjemmenettverket ditt: ikke videresend porten fra internett.

For å hindre at én enhet leser eller endrer topics til en annen, legger du til en ACL-fil (`acl_file` i `mosquitto.conf`, se [Mosquitto-dokumentasjonen](https://mosquitto.org/man/mosquitto-conf-5.html)). Gi Node-RED alle topics og hver enhet bare sine egne:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto leser filen når den starter, eller når den blir bedt om å laste inn på nytt.

## Tasmota {#tasmota}

Åpne **Configuration** og deretter **MQTT** på nettsiden til hver enhet i Tasmota, og skriv inn adressen til brokeren, brukernavnet og passordet til enheten og et topic som `kitchen-plug`. Tasmota lytter da på `cmnd/kitchen-plug/...` og rapporterer på `stat/kitchen-plug/...` og `tele/kitchen-plug/...`. Se [MQTT-dokumentasjonen til Tasmota](https://tasmota.github.io/docs/MQTT/).

## I Node-RED {#node-red}

Legg til brokeren din én gang i en hvilken som helst **mqtt in**- eller **mqtt out**-node (blyantknappen ved siden av **Server**). Oppskriftene bruker en broker som heter *Local MQTT broker*, på `localhost`: endre den til din egen.

## ESPHome og egen fastvare {#other-firmware}

ESPHome har en [MQTT-komponent](https://esphome.io/components/mqtt.html): gi den adressen til brokeren og et brukernavn, så publiserer den statusen til hver entitet og lytter etter kommandoer på topics under navnet på enheten. For egen fastvare velger du ett kommando-topic og ett status-topic per enhet. I Node-RED har flyten samme oppsett som Tasmota-oppskriftene: en funksjon gjør hver kommando om til en MQTT-melding, og en **mqtt in**-node sender statusen til enheten tilbake.

## Zigbee2MQTT og Home Assistant {#more}

- Zigbee-enheter via Zigbee2MQTT: se [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Enheter du allerede styrer i Home Assistant: se [Home Assistant](/help/guides/home-assistant).
