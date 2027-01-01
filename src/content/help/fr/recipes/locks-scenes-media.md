---
title: Serrures, scènes et multimédia
summary: Verrouiller et déverrouiller, lancer des scènes, et piloter téléviseurs et amplificateurs.
order: 7
source: 4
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

La commande est `Activate` avec `msg.payload` `"ON"`. Les scènes n'ont pas d'état : un nœud d'état les ignore.

### Désactiver une scène {#scene-off}

Cochez **Peut être désactivée** sous Activité / Scène pour qu'on puisse dire « désactive » à la scène, à Alexa ou à Google. Votre flux reçoit alors `Deactivate` avec `msg.payload` `"OFF"`. C'est votre flux qui décide ce que signifie désactiver, par exemple remettre les lumières comme elles étaient. Il faut la version 0.5.0 des nœuds Node-RED.

## Serrures {#locks}

**Type d'appareil :** Serrure connectée. **Interface :** Serrure. Les commandes sont `Lock` et `Unlock`, avec le même texte dans `msg.payload`. Signalez `{ "lock": "LOCKED" }` ou `"UNLOCKED"` comme état.

Google exige un code PIN pour les serrures : consultez [Pièces et codes PIN](/help/devices/rooms-and-pin). Les serrures ne sont pas disponibles dans tous les pays d'Alexa.

## Téléviseurs et amplificateurs {#media}

**Type d'appareil :** Multimédia ou Enceinte. Choisissez les interfaces que possède votre appareil :

| Interface | msg.command | msg.payload |
|---|---|---|
| Entrée | `SelectInput` | de `HDMI1` à `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Chaîne | `ChangeChannel`, `SkipChannels` | le numéro ou le nom, sous forme de texte : `"101"`, `"BBC 1"` ; pour `SkipChannels`, de combien de chaînes avancer ou reculer : `1`, `-1` |
| Lecture | `Play`, `Pause`, `Stop`, `Next` et d'autres | identique à msg.command |
| Enceinte | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` ou `-10`, `"ON"` ou `"OFF"` |

L'entrée, la chaîne, le volume et la coupure du son fonctionnent avec Alexa et Google. Google change de chaîne par numéro. La lecture fonctionne uniquement avec Alexa.

Enceinte (basique) n'a pas de `SetVolume`. Alexa et Google montent ou baissent le volume par paliers. Google coupe aussi le son, avec la version 0.5.0 des nœuds Node-RED.

### Entrées {#inputs}

| Vous dites | msg.payload |
|---|---|
| « HDMI 1 » à « HDMI 4 » | de `HDMI1` à `HDMI4` |
| « Phono » (avec Google, aussi « record player ») | `phono` |
| « Aux 1 » (avec Google, aussi « audio 1 ») | `audio1` |
| « Aux 2 » (avec Google, aussi « audio 2 ») | `audio2` |
| « Media player » (avec Google, aussi « Chromecast ») | `chromecast` |

Google reçoit ces noms uniquement en anglais. Signalez l'entrée comme état avec la même valeur, par exemple `{ "input": "HDMI1" }`.
