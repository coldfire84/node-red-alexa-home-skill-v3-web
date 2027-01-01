---
title: Messaggi per ogni interfaccia
summary: Cosa contengono msg.command e msg.payload per ogni comando.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Ogni messaggio di un nodo **alexa-smart-home-v3** contiene `msg.command` (il comando) e `msg.payload` (il suo valore), uguali per Alexa e Google ovunque entrambi inviino il comando. Contiene anche `msg.name` (il nome del dispositivo), `msg.topic` (l'impostazione Topic del nodo, vuota se non ne imposti una) e `msg.acknowledge`.

I messaggi di Alexa contengono anche `msg.extraInfo`, che di solito è vuoto. I messaggi di Google contengono `msg.params`, che contiene i parametri propri di Google. Conserva `msg._messageId`, `msg._endpointId` e `msg._confId` se invii il messaggio a un nodo di risposta.

| Interfaccia | msg.command | msg.payload | Da |
|---|---|---|---|
| Accensione | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Entrambi |
| Luminosità | `SetBrightness` | da 0 a 100 | Entrambi |
| Luminosità | `AdjustBrightness` | da -100 a 100 | Alexa |
| Colore | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Entrambi |
| Temperatura colore | `SetColorTemperature` | kelvin, ad esempio 2700 | Entrambi |
| Temperatura colore | `IncreaseColorTemperature`, `DecreaseColorTemperature` | uguale a msg.command | Alexa |
| Percentuale | `SetPercentage`, `AdjustPercentage` | da 0 a 100, da -100 a 100 | Alexa |
| Intervallo | `SetRangeValue` | da 0 a 100 (tende), da 0 a 10 (altri); ventilatori con Google da `"S1"` a `"S10"` | Entrambi |
| Intervallo | `AdjustRangeValue` | una variazione, ad esempio -10 | Alexa |
| Termostato | `SetTargetTemperature` | una temperatura | Entrambi |
| Termostato | `AdjustTargetTemperature` | una variazione, ad esempio 1 o -1 | Alexa |
| Termostato | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Entrambi |
| Serratura | `Lock`, `Unlock` | uguale a msg.command | Entrambi |
| Scena | `Activate` | `"ON"` | Entrambi |
| Scena | `Deactivate` | `"OFF"` | Entrambi |
| Ingresso | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Entrambi |
| Canale | `ChangeChannel` | `"101"` o un nome come `"BBC 1"` | Entrambi |
| Canale | `SkipChannels` | di quanti canali spostarsi, ad esempio 1 o -1 | Entrambi |
| Riproduzione | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | uguale a msg.command | Entrambi |
| Altoparlante | `SetVolume` | da 0 a 100 | Entrambi |
| Altoparlante | `AdjustVolume` | una variazione, ad esempio 10 o -10; da Google, un numero di passi | Entrambi |
| Altoparlante (base) | `AdjustVolume` | un numero di passi, ad esempio 10 o -10 | Alexa |
| Altoparlante | `SetMute` | `"ON"`, `"OFF"` | Entrambi |
| Altoparlante (base) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Le temperature del termostato arrivano nella scala del dispositivo, da entrambi, e i comandi contengono anche `msg.temperatureScale`: `CELSIUS` o `FAHRENHEIT`. Una richiesta nell'altra scala viene prima convertita. Un termostato in Fahrenheit usato con Google richiede la versione 0.6.0 dei nodi Node-RED perché la scala indicata sia quella giusta.

- `ON` arriva solo da Google. Chiede al termostato di tornare alla modalità che aveva prima di essere spento. Il nodo di stato non accetta `ON` come stato: riporta il tuo impianto alla sua ultima modalità e segnala quella modalità, ad esempio `HEAT`. Consulta [termostati](/help/recipes/thermostats#on).
- Google invia Riproduzione come `Play`, `Pause`, `Stop`, `Next` e `Previous`.
- Google cambia canale per numero. Alexa dà anche il nome di un canale.
- I nodi passano `Deactivate` quando Alexa o Google lo inviano. Questo servizio configura le scene come scene che non si possono spegnere, quindi di norma non arriva.
- La richiesta di Google di tornare all'ultimo canale (`returnChannel`) non è supportata: viene risposto con un errore.
- A un comando che i nodi non supportano viene risposto subito con un errore, e il nodo mostra un avviso che lo nomina.

Un esempio, per "Alexa, imposta Bedroom Light all'80%":

```json
{
  "topic": "",
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
