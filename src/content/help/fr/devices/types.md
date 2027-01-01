---
title: Types d'appareils et ce que chaque assistant prend en charge
summary: Choisissez le bon type et les bonnes interfaces, et voyez ce qu'Alexa et Google en font.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Chaque appareil a un **type d'appareil** (ce qu'il est) et une ou plusieurs **interfaces** (ce qu'il sait faire). Le type détermine l'icône et les mots que les assistants comprennent. Les interfaces déterminent quelles commandes arrivent dans votre flux.

Alexa reçoit toutes les interfaces. Google reçoit les interfaces qui ont une fonction Google correspondante, et seulement pour les types d'appareils que Google prend en charge. Vous n'avez pas besoin d'appareils séparés pour Alexa et Google.

## Types d'appareils {#types}

| Type d'appareil | Alexa | Google | Idéal pour |
|---|---|---|---|
| Lumière / Ampoule | Oui | Oui | Lampes, ampoules, rubans LED |
| Prise connectée | Oui | Oui | Tout ce qui se branche : ventilateurs, radiateurs, bouilloires |
| Interrupteur connecté | Oui | Oui | Interrupteurs muraux et relais |
| Ventilateur | Oui | Oui | Ventilateurs à plusieurs vitesses |
| Store intérieur, Store extérieur | Oui | Oui | Stores, rideaux, auvents |
| Thermostat / CVC | Oui | Oui | Chauffage, climatisation |
| Serrure connectée | Oui | Oui | Serrures de porte |
| Activité / Scène | Oui | Oui | Plusieurs appareils à la fois (« soirée cinéma ») |
| Multimédia | Oui | Oui | Téléviseurs, lecteurs multimédias, amplificateurs audio-vidéo |
| Enceinte | Oui | Oui | Amplificateurs et enceintes |
| Capteur de contact | Oui | Oui | Portes et fenêtres |
| Détecteur de mouvement | Oui | Oui | Détecteurs de mouvement |
| Capteur de température/humidité | Oui | Oui | Température et humidité intérieures ou extérieures |
| Avancé / Autre | Oui | Non | Tout le reste (Alexa uniquement) |

## Interfaces {#interfaces}

| Interface | Ce que vous pouvez dire | Alexa | Google |
|---|---|---|---|
| Alimentation | « Allume Lumière cuisine » | Oui | Oui |
| Luminosité | « Mets Lumière salon à 50 % », « Baisse Lumière salon » | Oui | Régler un niveau |
| Couleur | « Mets Lumière salon en vert » | Oui | Oui |
| Température de couleur | « Mets Lumière salon en blanc chaud », « Rends-la plus froide » | Oui | Régler une nuance |
| Pourcentage | « Mets Ventilateur chambre à 50 % » | Oui | Non |
| Plage | « Ouvre Store cuisine », « Mets la vitesse du ventilateur à 3 » | Oui | Stores, ventilateurs et thermostats |
| Thermostat | « Mets Thermostat à 21 degrés » | Oui | Oui |
| Serrure | « Verrouille Porte d'entrée » | Oui | Oui, avec un code PIN facultatif |
| Scène | « Active Soirée cinéma » | Activer, et désactiver si l'option est cochée | Activer, et désactiver si l'option est cochée |
| Entrée | « Mets l'entrée HDMI 1 sur Ampli AV » | Oui | Oui |
| Chaîne | « Mets la chaîne 101 sur Télé salon » | Oui | Par numéro |
| Lecture | « Mets Télé cuisine en pause » | Oui | Pause, reprise, arrêt, suivant, précédent |
| Enceinte | « Règle le volume d'Ampli AV à 50 » | Oui | Volume et coupure du son |
| Enceinte (basique) | « Monte le volume d'Ampli AV » | Oui | Hausse et baisse du volume, coupure du son |
| Capteur de contact | « Est-ce que Fenêtre cuisine est ouverte ? » | Oui | Oui |
| Détecteur de mouvement | Lance une routine Alexa | Oui | Affiché dans l'application Google Home |
| Capteur de température | « Quelle est la température du salon ? » | Oui | Oui |
| Capteur d'humidité | Affiché avec l'appareil ; Alexa n'indique aucune demande vocale pour lui | Oui | Oui |

La version 0.5.0 des nœuds Node-RED transmet à votre flux chaque commande de ce tableau, quel que soit l'assistant qui l'envoie. Consultez les [messages pour chaque interface](/help/reference/messages) pour savoir ce qui arrive. Les noms des entrées se trouvent dans [Téléviseurs et amplificateurs](/help/recipes/locks-scenes-media#inputs).

## Bon à savoir {#notes}

- Les **thermostats** ont une seule température de consigne. Les thermostats avec des consignes séparées pour le chauffage et la climatisation ne sont pas pris en charge. Ils ont besoin du mode Chauffage ou Climatisation (Alexa en exige un). Les températures arrivent dans votre flux dans l'unité de l'appareil, depuis Alexa comme depuis Google. Un thermostat en Fahrenheit utilisé avec Google a besoin de la version 0.6.0 des nœuds Node-RED.
- La **plage** va de 0 (fermé) à 100 (ouvert) pour les stores, et de 0 à 10 pour les autres appareils, avec faible (1), moyen (5) et élevé (10).
- La **température de couleur** a besoin d'une plage en kelvins entiers, de 1000 à 10000. Les nuances nommées d'Alexa vont de 2200 (blanc chaud) à 7000 (blanc froid).
- **Enceinte (basique)** ne peut pas être réglée sur un volume précis. Alexa et Google montent ou baissent le volume par paliers.
- **Peut être désactivée** (pour Activité / Scène) vous permet de dire « désactive » à une scène. Consultez [désactiver une scène](/help/recipes/locks-scenes-media#scene-off).
- **Enceinte (basique)** avec Google, et **Peut être désactivée**, ont besoin de la version 0.5.0 des nœuds Node-RED. Ces options sont proposées dès que le service a vu sur votre compte un bridge avec cette version, et aucun plus ancien.
- Les **capteurs** ne reçoivent pas de commandes. Activez Signaler l'état et envoyez leur état depuis votre flux. Google affiche un capteur dès que le service lui a envoyé votre liste d'appareils, et sa mesure dès que votre flux en a signalé une.
- La plage de température d'un thermostat est aussi envoyée à Google. Google ne propose donc que des températures comprises dans cette plage.
- **Afficher comme rideau dans Google Home** (pour Store intérieur) envoie le store à Google comme rideau, qui accepte les mêmes commandes. Alexa reçoit toujours un store.
- **Humidité** peut être ajoutée à un capteur de température ou à un thermostat. Il faut la version 0.6.0 des nœuds Node-RED, qui envoient `humidity` au service.
- Les fonctions d'Alexa varient selon le pays et la langue. Amazon les présente dans sa [liste des interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Noms dans la documentation d'Alexa et de Google {#names}

Amazon et Google ont chacun leur propre nom pour chaque interface. Utilisez ces noms pour les retrouver dans la documentation pour les développeurs d'[Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) et de [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Interface | Interface Alexa | Trait Google |
|---|---|---|
| Alimentation | `Alexa.PowerController` | `OnOff` |
| Luminosité | `Alexa.BrightnessController` | `Brightness` |
| Couleur | `Alexa.ColorController` | `ColorSetting` |
| Température de couleur | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Pourcentage | `Alexa.PercentageController` | aucun |
| Plage | `Alexa.RangeController` | `OpenClose` (stores), `FanSpeed` (ventilateurs et thermostats) |
| Thermostat | `Alexa.ThermostatController`, une seule consigne | `TemperatureSetting` |
| Serrure | `Alexa.LockController` | `LockUnlock` |
| Scène | `Alexa.SceneController` | `Scene` |
| Entrée | `Alexa.InputController` | `InputSelector` |
| Chaîne | `Alexa.ChannelController` | `Channel` |
| Lecture | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Enceinte | `Alexa.Speaker` | `Volume` |
| Enceinte (basique) | `Alexa.StepSpeaker` | `Volume` (dans un seul sens, sans niveau de volume) |
| Capteur de contact | `Alexa.ContactSensor` | `OpenClose` |
| Détecteur de mouvement | `Alexa.MotionSensor` | `OccupancySensing` |
| Capteur de température | `Alexa.TemperatureSensor` | `TemperatureSetting` (température de la pièce) |
| Capteur d'humidité | `Alexa.HumiditySensor` | `HumiditySetting` (capteurs), `TemperatureSetting` (thermostats) |
