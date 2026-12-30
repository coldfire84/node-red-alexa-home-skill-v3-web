---
title: Messages pour chaque interface
summary: Ce que contiennent msg.command et msg.payload pour chaque commande.
order: 1
source: 2
related: reference/state-messages, devices/types
---

Chaque message d'un nœud **alexa-smart-home-v3** contient `msg.command` (la commande) et `msg.payload` (sa valeur), identiques pour Alexa et Google chaque fois que les deux envoient la commande. Il contient aussi `msg.name` (le nom de l'appareil) et `msg.acknowledge`.

Les messages d'Alexa contiennent aussi `msg.extraInfo`, qui est généralement vide. Les messages de Google contiennent `msg.params`, qui contient les paramètres propres à Google. Conservez `msg._messageId`, `msg._endpointId` et `msg._confId` si vous envoyez le message à un nœud de réponse.

| Interface | msg.command | msg.payload | Source |
|---|---|---|---|
| Alimentation | `TurnOn`, `TurnOff` | `"ON"`, `"OFF"` | Les deux |
| Luminosité | `SetBrightness` | 0 à 100 | Les deux |
| Luminosité | `AdjustBrightness` | -100 à 100 | Alexa |
| Couleur | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | Les deux |
| Température de couleur | `SetColorTemperature` | en kelvins, par exemple 2700 | Les deux |
| Température de couleur | `IncreaseColorTemperature`, `DecreaseColorTemperature` | identique à msg.command | Alexa |
| Pourcentage | `SetPercentage`, `AdjustPercentage` | 0 à 100, -100 à 100 | Alexa |
| Plage | `SetRangeValue` | 0 à 100 (stores), 0 à 10 (autres) ; ventilateurs avec Google de `"S1"` à `"S10"` | Les deux |
| Plage | `AdjustRangeValue` | une variation, par exemple -10 | Alexa |
| Thermostat | `SetTargetTemperature` | une température | Les deux |
| Thermostat | `AdjustTargetTemperature` | une variation, par exemple 1 ou -1 | Alexa |
| Thermostat | `SetThermostatMode` | `AUTO`, `COOL`, `HEAT`, `ECO`, `OFF`, `ON` (Google) | Les deux |
| Serrure | `Lock`, `Unlock` | identique à msg.command | Les deux |
| Scène | `Activate` | `"ON"` | Les deux |
| Entrée | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Alexa |
| Chaîne | `ChangeChannel` | `"101"` ou un nom comme `"BBC 1"` | Alexa |
| Lecture | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | identique à msg.command | Alexa |
| Enceinte | `SetVolume` | 0 à 100 | Les deux |
| Enceinte, Enceinte (basique) | `AdjustVolume` | une variation ; des paliers pour Enceinte (basique) | Alexa |
| Enceinte | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Les commandes de thermostat d'Alexa contiennent aussi `msg.temperatureScale` (`CELSIUS` ou `FAHRENHEIT`). Les commandes de thermostat de Google sont toujours en degrés Celsius.

Un exemple, pour « Alexa, mets Bedroom Light à 80 % » :

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
