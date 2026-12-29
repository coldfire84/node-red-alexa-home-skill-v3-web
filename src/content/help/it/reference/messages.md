---
title: Messaggi per ogni interfaccia
summary: Cosa contengono msg.command e msg.payload per ogni comando.
order: 1
source: 1
related: reference/state-messages, devices/types
---

Ogni messaggio di un nodo **alexa-smart-home-v3** contiene `msg.command` (il comando) e `msg.payload` (il suo valore), uguali per Alexa e Google ovunque entrambi inviino il comando. Contiene anche `msg.name` (il nome del dispositivo) e `msg.acknowledge`.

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
| Ingresso | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Canale | `ChangeChannel` | `"101"` o un nome come `"BBC 1"` | Alexa |
| Riproduzione | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | uguale a msg.command | Alexa |
| Altoparlante | `SetVolume` | da 0 a 100 | Entrambi |
| Altoparlante, Altoparlante (base) | `AdjustVolume` | una variazione; a passi per Altoparlante (base) | Alexa |
| Altoparlante | `SetMute` | `"ON"`, `"OFF"` | Alexa |

I comandi del termostato di Alexa contengono anche `msg.temperatureScale` (`CELSIUS` o `FAHRENHEIT`). I comandi del termostato di Google sono sempre in gradi Celsius.

Un esempio, per "Alexa, imposta Bedroom Light all'80%":

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
