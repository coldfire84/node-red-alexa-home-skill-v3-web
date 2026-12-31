---
title: "Termostater: temperatur og tilstand"
summary: Indstil en ønsket temperatur og en tilstand, og vis rumtemperaturen.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Enhedstype:** Termostat/HVAC. **Grænseflade:** Termostat (tilføj Temperatursensor for at melde rumtemperaturen). Vælg de tilstande, din varme har; Varme eller Køling er påkrævet. Slå **Rapportér status** til. En termostat har én ønsket temperatur: termostater med separate ønskede temperaturer til varme og køling understøttes ikke.

```warning
Google bruger altid grader Celsius, uanset hvilken skala enheden er sat til. Brug Celsius til en termostat, du styrer med Google.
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

Temperaturkommandoer har også `msg.temperatureScale`: `CELSIUS` eller `FAHRENHEIT` fra Alexa, altid `CELSIUS` fra Google. En temperatur uden for det interval, der er angivet for enheden, bliver afvist, før den når dit flow; relative ændringer bliver ikke tjekket, så hold dig inden for din varmes grænser i funktionen.

## Tilstanden On {#on}

On er en tilstand i Google. Når Google sætter en termostat til on, får dit flow `SetThermostatMode` med `ON`. Google mener "gå tilbage til tilstanden fra før, den blev slukket". Status-noden accepterer ikke `ON` som `thermostatMode`, så meld den ikke. Sæt din varme tilbage til dens seneste tilstand, og meld den tilstand, for eksempel `HEAT`. Flowet ovenfor gør det.
