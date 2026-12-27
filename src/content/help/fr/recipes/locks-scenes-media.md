---
title: Serrures, scènes et multimédia
summary: Verrouiller et déverrouiller, lancer des scènes, et piloter téléviseurs et amplificateurs.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scènes {#scenes}

**Type d'appareil :** Activité / Scène. **Interface :** Scène. Une seule phrase lance plusieurs choses à la fois.

```say
« Alexa, active Soirée cinéma »
« Hey Google, active Soirée cinéma »
```

```flow scenes
```

La commande est `Activate` avec `msg.payload` `"ON"`. Les scènes n'ont pas d'état : ne les reliez pas à un nœud d'état.

## Serrures {#locks}

**Type d'appareil :** Serrure connectée. **Interface :** Serrure. Les commandes sont `Lock` et `Unlock`, avec le même texte dans `msg.payload`. Signalez `{ "lock": "LOCKED" }` ou `"UNLOCKED"` comme état.

Google exige un code PIN pour les serrures : consultez [Pièces et codes PIN](/help/devices/rooms-and-pin). Les serrures ne sont pas disponibles dans tous les pays d'Alexa.

## Téléviseurs et amplificateurs {#media}

**Type d'appareil :** Multimédia ou Enceinte. Choisissez les interfaces que possède votre appareil :

| Interface | msg.command | msg.payload |
|---|---|---|
| Entrée | `SelectInput` | de `HDMI1` à `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Chaîne | `ChangeChannel` | le numéro ou le nom, sous forme de texte : `"101"`, `"BBC 1"` |
| Lecture | `Play`, `Pause`, `Stop`, `Next` et d'autres | identique à msg.command |
| Enceinte | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` ou `-10`, `"ON"` ou `"OFF"` |

L'entrée, la chaîne, la lecture et la coupure du son fonctionnent uniquement avec Alexa ; Google peut régler et modifier le volume.
