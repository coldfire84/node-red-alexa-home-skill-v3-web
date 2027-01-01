---
title: Messages pour chaque interface
summary: Ce que contiennent msg.command et msg.payload pour chaque commande.
order: 1
source: 6
related: reference/state-messages, devices/types
---

Chaque message d'un nœud **alexa-smart-home-v3** contient `msg.command` (la commande) et `msg.payload` (sa valeur), identiques pour Alexa et Google chaque fois que les deux envoient la commande. Il contient aussi `msg.name` (le nom de l'appareil), `msg.topic` (le réglage Topic du nœud, vide sauf si vous en définissez un) et `msg.acknowledge`.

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
| Scène | `Deactivate` | `"OFF"` | Les deux |
| Entrée | `SelectInput` | `HDMI1`-`HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` | Les deux |
| Chaîne | `ChangeChannel` | `"101"` ou un nom comme `"BBC 1"` | Les deux |
| Chaîne | `SkipChannels` | de combien de chaînes avancer ou reculer, par exemple 1 ou -1 | Les deux |
| Lecture | `Play`, `Pause`, `Stop`, `FastForward`, `Rewind`, `Next`, `Previous`, `StartOver` | identique à msg.command | Les deux |
| Enceinte | `SetVolume` | 0 à 100 | Les deux |
| Enceinte | `AdjustVolume` | une variation, par exemple 10 ou -10 ; venant de Google, un nombre de paliers | Les deux |
| Enceinte (basique) | `AdjustVolume` | un nombre de paliers, par exemple 10 ou -10 | Alexa |
| Enceinte | `SetMute` | `"ON"`, `"OFF"` | Les deux |
| Enceinte (basique) | `SetMute` | `"ON"`, `"OFF"` | Alexa |

Les températures du thermostat arrivent dans l'unité de l'appareil, venant des deux, et les commandes contiennent aussi `msg.temperatureScale` : `CELSIUS` ou `FAHRENHEIT`. Une demande faite dans l'autre unité est d'abord convertie. Un thermostat en degrés Fahrenheit utilisé avec Google nécessite la version 0.6.0 des nœuds Node-RED pour que l'indication soit correcte.

- `ON` vient uniquement de Google. Il demande au thermostat de revenir au mode qu'il avait avant d'être arrêté. Le nœud d'état n'accepte pas `ON` comme état : remettez votre chauffage dans son dernier mode et signalez ce mode, par exemple `HEAT`. Consultez [thermostats](/help/recipes/thermostats#on).
- Google envoie Lecture sous la forme `Play`, `Pause`, `Stop`, `Next` et `Previous`.
- Google change de chaîne par numéro. Alexa donne aussi le nom d'une chaîne.
- Les nœuds transmettent `Deactivate` quand Alexa ou Google l'envoie. Ce service configure les scènes comme ne pouvant pas être désactivées : cette commande n'arrive donc normalement pas.
- La demande de Google pour revenir à la chaîne précédente (`returnChannel`) n'est pas prise en charge : elle reçoit une réponse d'échec.
- Une commande que les nœuds ne prennent pas en charge reçoit immédiatement une réponse d'échec, et le nœud affiche un avertissement qui la nomme.

Un exemple, pour « Alexa, mets Bedroom Light à 80 % » :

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
