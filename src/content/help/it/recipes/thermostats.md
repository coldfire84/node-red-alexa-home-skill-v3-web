---
title: "Termostati: temperatura e modalità"
summary: Imposta una temperatura desiderata e una modalità, e mostra la temperatura della stanza.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Tipo di dispositivo:** Termostato/ climatizzazione. **Interfaccia:** Termostato. Su un nuovo dispositivo, Sensore di temperatura viene selezionato insieme per segnalare la temperatura della stanza; deselezionalo se il tuo termostato non ha un sensore. Aggiungi Umidità per segnalare anche l'umidità; Google le mostra entrambe. Scegli le modalità del tuo impianto; Riscaldamento o Raffreddamento è obbligatorio. Attiva **Segnala stato**. Un termostato ha una sola temperatura desiderata: i termostati con temperature desiderate separate per riscaldamento e raffreddamento non sono supportati.

Google mostra l'umidità solo mentre il termostato segnala la sua modalità, la temperatura desiderata e la temperatura della stanza.

```warning
Un termostato in Fahrenheit usato con Google richiede la versione 0.6.0 dei nodi Node-RED, che indicano nei comandi di Google la scala del dispositivo.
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

Le temperature arrivano nella scala del dispositivo, sia da Alexa sia da Google, con `msg.temperatureScale` impostato su `CELSIUS` o `FAHRENHEIT`. Il servizio converte una richiesta nell'altra scala, al mezzo grado Celsius o al grado Fahrenheit intero più vicino. Una temperatura fuori dall'intervallo impostato per il dispositivo viene rifiutata prima di arrivare al tuo flow. Anche una variazione viene controllata quando il servizio conosce la temperatura desiderata, quindi segnalala dal tuo flow.

## La modalità Acceso {#on}

Acceso è una modalità di Google. Quando Google accende un termostato, il tuo flow riceve `SetThermostatMode` con `ON`. Google intende "torna alla modalità di prima dello spegnimento". Il nodo di stato non accetta `ON` come `thermostatMode`, quindi non segnalarlo. Riporta il tuo impianto alla sua ultima modalità e segnala quella modalità, ad esempio `HEAT`. Il flow qui sopra fa proprio questo.
