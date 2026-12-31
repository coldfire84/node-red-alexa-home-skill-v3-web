---
title: "Termostater: temperatur og modus"
summary: Still inn en måltemperatur og en modus, og vis romtemperaturen.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Enhetstype:** Termostat/varmepumpe. **Grensesnitt:** Termostat (legg til Temperatursensor for å rapportere romtemperaturen). Velg modusene oppvarmingen din har; Varme eller Kjøling er påkrevd. Slå på **Rapporter status**. En termostat har én måltemperatur: termostater med egne måltemperaturer for oppvarming og kjøling støttes ikke.

```warning
Google bruker alltid grader Celsius, uansett hvilken skala enheten er satt til. Bruk Celsius for en termostat du styrer med Google.
```

## Dette kan du si {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, sett [[device|Hall Thermostat]] til varme"
```

## Flyten {#flow}

Funksjonen husker måltemperaturen og modusen, rapporterer dem som status og sender dem til debug-noden: bytt den ut med nodene for oppvarmingen din. Den nederste raden rapporterer romtemperaturen fra en Tasmota-sensor.

```flow thermostats
```

## Importer den {#import}

1. Velg **Kopier flyt**, åpne deretter hovedmenyen i Node-RED og velg **Import**. Lim inn og velg **Import**.
2. Dobbeltklikk på hver **alexa-smart-home-v3**-node (og statusnoden), velg kontoen din og enheten din, og velg deretter **Done**.
3. Velg MQTT-brokeren din i **tele/hall-sensor/SENSOR**, og endre topic for noden til topic for sensoren din.
4. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Dette kommer fram i flyten din {#messages}

| Du sier | msg.command | msg.payload |
|---|---|---|
| "set to 21 degrees" | `SetTargetTemperature` | `21` |
| "raise the temperature" (bare Alexa) | `AdjustTargetTemperature` | `1` eller `-1` |
| "set to heat" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` eller `ON` (bare Google) |

Temperaturkommandoer har også `msg.temperatureScale`: `CELSIUS` eller `FAHRENHEIT` fra Alexa, alltid `CELSIUS` fra Google. En temperatur utenfor området som er satt for enheten, blir avvist før den når flyten din; relative endringer blir ikke kontrollert, så hold deg innenfor grensene til oppvarmingen din i funksjonen.

## Modusen On {#on}

On er en modus i Google. Når Google setter en termostat til on, får flyten din `SetThermostatMode` med `ON`. Google mener "gå tilbake til modusen fra før den ble slått av". Statusnoden godtar ikke `ON` som `thermostatMode`, så ikke rapporter den. Sett oppvarmingen tilbake til den siste modusen, og rapporter den modusen, for eksempel `HEAT`. Flyten over gjør dette.
