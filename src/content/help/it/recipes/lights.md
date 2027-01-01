---
title: "Luci: accensione, spegnimento e luminosità"
summary: Accendi e spegni una luce, regolane la luminosità e mostrane lo stato nelle app Alexa e Google.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Tipo di dispositivo:** Luce/ lampadina. **Interfacce:** Accensione, Luminosità. Funziona con Alexa e Google. Attiva **Segnala stato** per il dispositivo.

## Cosa puoi dire {#say}

```say
"Alexa, accendi [[device]]"
"Hey Google, imposta [[device]] al 40 percento"
"Alexa, abbassa [[device]]"
```

## Il flow {#flow}

La function trasforma ogni comando in un messaggio per una luce con firmware Tasmota, inviato tramite MQTT. Per un altro tipo di luce modifica la function, oppure sostituiscila insieme al nodo MQTT con i nodi per la tua luce.

```flow lights
```

## Importalo {#import}

1. Scegli **Copia flow**, poi in Node-RED apri il menu principale e scegli **Import**. Incolla e scegli **Import**.
2. Fai doppio clic su ogni nodo **alexa-smart-home-v3** (e sul suo nodo di stato), scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
3. Fai doppio clic su **Send to the light** e scegli il tuo broker MQTT. La function invia al topic Tasmota [[topic]], ricavato dal nome del tuo dispositivo. Se la tua luce usa un altro topic, cambialo nella function.
4. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Cosa arriva nel tuo flow {#messages}

| Dici | msg.command | msg.payload |
|---|---|---|
| "accendi" | `TurnOn` | `"ON"` |
| "spegni" | `TurnOff` | `"OFF"` |
| "imposta al 40 percento" | `SetBrightness` | `40` |
| "più luminosa", "abbassa" (solo Alexa) | `AdjustBrightness` | `25` o `-25` |

Ogni messaggio contiene anche `msg.name` (il nome del dispositivo) e `msg.acknowledge`. Consulta i [messaggi per ogni interfaccia](/help/reference/messages).

## Mostrare lo stato della luce {#state}

Il flow invia ogni comando anche al nodo di stato, così le app Alexa e Google mostrano la luce accesa o spenta e con la luminosità impostata. Per "più luminosa" e "abbassa", il nodo di stato aggiunge la variazione all'ultima luminosità che ha segnalato. Con la versione 0.6.0 dei nodi Node-RED conserva quella luminosità quando fai un deploy, e dopo l'avvio di Node-RED usa l'ultima luminosità che il servizio ha, una volta ricevuto l'elenco dei dispositivi. Quando puoi, segnala dal tuo flow la luminosità reale della luce (consulta [Segnalare lo stato](/help/state/report-state)).
