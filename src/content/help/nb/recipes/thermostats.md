---
title: "Termostater: temperatur og modus"
summary: Still inn en måltemperatur og en modus, og vis romtemperaturen.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Enhetstype:** Termostat/varmepumpe. **Grensesnitt:** Termostat. På en ny enhet krysses Temperatursensor av sammen med den, slik at romtemperaturen rapporteres; fjern avkrysningen hvis termostaten din ikke har en sensor. Legg til Luftfuktighet for å rapportere luftfuktigheten også; Google viser begge. Velg modusene oppvarmingen din har; Varme eller Kjøling er påkrevd. Slå på **Rapporter status**. En termostat har én måltemperatur: termostater med egne måltemperaturer for oppvarming og kjøling støttes ikke.

Google viser luftfuktigheten bare mens termostaten rapporterer modusen, måltemperaturen og romtemperaturen.

```warning
En Fahrenheit-termostat som brukes med Google, krever versjon 0.6.0 av Node-RED-nodene, som merker Googles kommandoer med enhetens skala.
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

Temperaturer kommer fram i enhetens egen skala, fra både Alexa og Google, med `msg.temperatureScale` satt til `CELSIUS` eller `FAHRENHEIT`. Tjenesten regner om en forespørsel i den andre skalaen, til nærmeste halve grad Celsius eller hele grad Fahrenheit. En temperatur utenfor området som er satt for enheten, blir avvist før den når flyten din. En endring blir også kontrollert når tjenesten kjenner måltemperaturen, så rapporter den fra flyten din.

## Modusen On {#on}

On er en modus i Google. Når Google setter en termostat til on, får flyten din `SetThermostatMode` med `ON`. Google mener "gå tilbake til modusen fra før den ble slått av". Statusnoden godtar ikke `ON` som `thermostatMode`, så ikke rapporter den. Sett oppvarmingen tilbake til den siste modusen, og rapporter den modusen, for eksempel `HEAT`. Flyten over gjør dette.
