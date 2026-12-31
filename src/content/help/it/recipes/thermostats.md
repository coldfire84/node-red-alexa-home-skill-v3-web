---
title: "Termostati: temperatura e modalità"
summary: Imposta una temperatura desiderata e una modalità, e mostra la temperatura della stanza.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Tipo di dispositivo:** Termostato/ climatizzazione. **Interfaccia:** Termostato (aggiungi Sensore di temperatura per segnalare la temperatura della stanza). Scegli le modalità del tuo impianto; Riscaldamento o Raffreddamento è obbligatorio. Attiva **Segnala stato**. Un termostato ha una sola temperatura desiderata: i termostati con temperature desiderate separate per riscaldamento e raffreddamento non sono supportati.

```warning
Google usa sempre i gradi Celsius, qualunque scala sia impostata sul dispositivo. Usa Celsius per un termostato che controlli con Google.
```

## Cosa puoi dire {#say}

```say
"Alexa, imposta [[device|Hall Thermostat]] a 21 gradi"
"Alexa, alza la temperatura di [[device|Hall Thermostat]]"
"Hey Google, imposta [[device|Hall Thermostat]] su riscaldamento"
```

## Il flow {#flow}

La function ricorda la temperatura desiderata e la modalità, le segnala come stato e le passa al nodo di debug: sostituiscilo con i nodi per il tuo impianto di riscaldamento. La riga in basso segnala la temperatura della stanza letta da un sensore Tasmota.

```flow thermostats
```

## Importalo {#import}

1. Scegli **Copia flow**, poi in Node-RED apri il menu principale e scegli **Import**. Incolla e scegli **Import**.
2. Fai doppio clic su ogni nodo **alexa-smart-home-v3** (e sul suo nodo di stato), scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
3. Scegli il tuo broker MQTT in **tele/hall-sensor/SENSOR** e cambia il topic con quello del tuo sensore.
4. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Cosa arriva nel tuo flow {#messages}

| Dici | msg.command | msg.payload |
|---|---|---|
| "imposta a 21 gradi" | `SetTargetTemperature` | `21` |
| "alza la temperatura" (solo Alexa) | `AdjustTargetTemperature` | `1` o `-1` |
| "imposta su riscaldamento" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` o `ON` (solo Google) |

I comandi di temperatura contengono anche `msg.temperatureScale`: `CELSIUS` o `FAHRENHEIT` da Alexa, sempre `CELSIUS` da Google. Una temperatura fuori dall'intervallo impostato per il dispositivo viene rifiutata prima di arrivare al tuo flow; le variazioni relative non vengono controllate, quindi rispetta i limiti del tuo impianto nella function.

## La modalità Acceso {#on}

Acceso è una modalità di Google. Quando Google accende un termostato, il tuo flow riceve `SetThermostatMode` con `ON`. Google intende "torna alla modalità di prima dello spegnimento". Il nodo di stato non accetta `ON` come `thermostatMode`, quindi non segnalarlo. Riporta il tuo impianto alla sua ultima modalità e segnala quella modalità, ad esempio `HEAT`. Il flow qui sopra fa proprio questo.
