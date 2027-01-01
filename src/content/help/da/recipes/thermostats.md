---
title: "Termostater: temperatur og tilstand"
summary: Indstil en ønsket temperatur og en tilstand, og vis rumtemperaturen.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Enhedstype:** Termostat/HVAC. **Grænseflade:** Termostat. På en ny enhed markeres Temperatursensor sammen med den, så rumtemperaturen kan meldes; fjern markeringen, hvis din termostat ikke har en sensor. Tilføj Luftfugtighed for også at melde luftfugtigheden; Google viser begge. Vælg de tilstande, din varme har; Varme eller Køling er påkrævet. Slå **Rapportér status** til. En termostat har én ønsket temperatur: termostater med separate ønskede temperaturer til varme og køling understøttes ikke.

Google viser kun luftfugtigheden, mens termostaten melder sin tilstand, sin ønskede temperatur og rumtemperaturen.

```warning
En Fahrenheit-termostat, der bruges med Google, kræver version 0.6.0 af Node-RED-noderne, som mærker Googles kommandoer med enhedens skala.
```

## Det kan du sige {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, sæt [[device|Hall Thermostat]] til varme"
```

## Flowet {#flow}

Funktionen husker den ønskede temperatur og tilstanden, melder dem som status og sender dem til debug-noden: erstat den med noderne til din varme. Den nederste række melder rumtemperaturen fra en Tasmota-sensor.

```flow thermostats
```

## Importér det {#import}

1. Vælg **Kopiér flow**, åbn derefter hovedmenuen i Node-RED, og vælg **Import**. Indsæt, og vælg **Import**.
2. Dobbeltklik på hver **alexa-smart-home-v3**-node (og dens status-node), vælg din konto og din enhed, og vælg derefter **Done**.
3. Vælg din MQTT-broker i **tele/hall-sensor/SENSOR**, og ret nodens topic til din sensors topic.
4. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Det, der kommer frem i dit flow {#messages}

| Du siger | msg.command | msg.payload |
|---|---|---|
| "set to 21 degrees" | `SetTargetTemperature` | `21` |
| "raise the temperature" (kun Alexa) | `AdjustTargetTemperature` | `1` eller `-1` |
| "set to heat" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` eller `ON` (kun Google) |

Temperaturer kommer frem i enhedens egen skala, fra Alexa og fra Google, med `msg.temperatureScale` sat til `CELSIUS` eller `FAHRENHEIT`. Tjenesten omregner en anmodning i den anden skala til nærmeste halve grad Celsius eller hele grad Fahrenheit. En temperatur uden for det interval, der er angivet for enheden, bliver afvist, før den når dit flow. En ændring bliver også tjekket, når tjenesten kender den ønskede temperatur, så meld den fra dit flow.

## Tilstanden On {#on}

On er en tilstand i Google. Når Google sætter en termostat til on, får dit flow `SetThermostatMode` med `ON`. Google mener "gå tilbage til tilstanden fra før, den blev slukket". Status-noden accepterer ikke `ON` som `thermostatMode`, så meld den ikke. Sæt din varme tilbage til dens seneste tilstand, og meld den tilstand, for eksempel `HEAT`. Flowet ovenfor gør det.
