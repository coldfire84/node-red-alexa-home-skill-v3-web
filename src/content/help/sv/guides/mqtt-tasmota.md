---
title: MQTT-enheter och Tasmota
summary: Kör en liten MQTT-broker hemma för enheter med Tasmota-firmware.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Många recept i den här hjälpen pratar med enheter som kör [Tasmota](https://tasmota.github.io/docs/)-firmware, via MQTT. Samma sak fungerar för [ESPHome](https://esphome.io/) och för firmware som du skriver själv. MQTT behöver en broker i ditt hemnätverk: ett litet program som både enheterna och Node-RED ansluter till.

```warning
Dina enheter ansluter till din egen broker, aldrig till den här tjänsten. Bara Node-RED-noderna ansluter till den här tjänsten, och de sköter den anslutningen åt dig. Lägg aldrig ditt kontolösenord på en enhet.
```

## En broker {#broker}

[Mosquitto](https://mosquitto.org/) är ett populärt val. Den körs på en liten dator som alltid är på, i Docker eller som tillägg i Home Assistant. Följ dess egen installationsguide, och:

- kräv användarnamn och lösenord (ställ in `allow_anonymous false`),
- ge varje enhet ett eget användarnamn, så att du kan ta bort en utan att påverka de andra,
- håll den i ditt hemnätverk: vidarebefordra inte dess port från internet.

För att hindra att en enhet läser eller ändrar en annans topics lägger du till en ACL-fil (`acl_file` i `mosquitto.conf`, se [Mosquitto-dokumentationen](https://mosquitto.org/man/mosquitto-conf-5.html)). Ge Node-RED alla topics och varje enhet bara sina egna:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto läser filen när den startar, eller när den blir ombedd att läsa in den igen.

## Tasmota {#tasmota}

Öppna **Configuration** och sedan **MQTT** på varje enhets webbsida i Tasmota, och ange din brokers adress, enhetens användarnamn och lösenord och ett topic som `kitchen-plug`. Tasmota lyssnar sedan på `cmnd/kitchen-plug/...` och rapporterar på `stat/kitchen-plug/...` och `tele/kitchen-plug/...`. Se [Tasmotas MQTT-dokumentation](https://tasmota.github.io/docs/MQTT/).

## I Node-RED {#node-red}

Lägg till din broker en gång i valfri **mqtt in**- eller **mqtt out**-nod (pennknappen bredvid **Server**). Recepten använder en broker som heter *Local MQTT broker* på `localhost`: ändra den till din egen.

## ESPHome och egen firmware {#other-firmware}

ESPHome har en [MQTT-komponent](https://esphome.io/components/mqtt.html): ange din brokers adress och ett användarnamn, så publicerar den varje entitets status och lyssnar efter kommandon på topics under enhetens namn. För egen firmware väljer du ett kommando-topic och ett status-topic per enhet. I Node-RED har flödet samma upplägg som Tasmota-recepten: en funktion gör om varje kommando till ett MQTT-meddelande, och en **mqtt in**-nod skickar tillbaka enhetens status.

## Zigbee2MQTT och Home Assistant {#more}

- Zigbee-enheter via Zigbee2MQTT: se [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Enheter som du redan styr i Home Assistant: se [Home Assistant](/help/guides/home-assistant).
