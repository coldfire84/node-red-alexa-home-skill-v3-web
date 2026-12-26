---
title: Types d'appareils et ce que chaque assistant prend en charge
summary: Choisissez le bon type et les bonnes interfaces, et voyez ce qu'Alexa et Google en font.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Chaque appareil a un **type d'appareil** (ce qu'il est) et une ou plusieurs **interfaces** (ce qu'il sait faire). Le type détermine l'icône et les mots que les assistants comprennent ; les interfaces déterminent quelles commandes arrivent dans votre flux.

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
| Capteur de contact | Oui | Non | Portes et fenêtres |
| Détecteur de mouvement | Oui | Non | Détecteurs de mouvement |
| Capteur de température | Oui | Non | Température intérieure ou extérieure |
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
| Scène | « Active Soirée cinéma » | Oui | Oui |
| Entrée | « Mets l'entrée HDMI 1 sur Ampli AV » | Oui | Non transmis à Node-RED |
| Chaîne | « Mets la chaîne 101 sur Télé salon » | Oui | Non transmis à Node-RED |
| Lecture | « Mets Télé cuisine en pause » | Oui | Non |
| Enceinte | « Règle le volume d'Ampli AV à 50 » | Oui | Volume uniquement |
| Enceinte (basique) | « Monte le volume d'Ampli AV » | Oui | Non |
| Capteur de contact | « Est-ce que Fenêtre cuisine est ouverte ? » | Oui | Non |
| Détecteur de mouvement | Lance une routine Alexa | Oui | Non |
| Capteur de température | « Quelle est la température du salon ? » | Oui | Non |

« Non transmis à Node-RED » : le service reçoit ces commandes Google, mais les nœuds Node-RED actuels (version 0.4.68) ne les transmettent pas à votre flux et affichent à la place l'avertissement « Google Assistant command unsupported! ». Utilisez Alexa pour ces commandes.

## Bon à savoir {#notes}

- Les **thermostats** ont besoin du mode Chauffage ou Climatisation (Alexa en exige un). Google utilise toujours les degrés Celsius, quelle que soit l'unité choisie : utilisez donc Celsius pour un thermostat piloté avec Google.
- La **plage** va de 0 (fermé) à 100 (ouvert) pour les stores, et de 0 à 10 pour les autres appareils, avec faible (1), moyen (5) et élevé (10).
- La **température de couleur** a besoin d'une plage en kelvins entiers, de 1000 à 10000. Les nuances nommées d'Alexa vont de 2200 (blanc chaud) à 7000 (blanc froid).
- Les **capteurs** ne reçoivent pas de commandes. Activez Signaler l'état et envoyez leur état depuis votre flux.
- Les fonctions d'Alexa varient selon le pays et la langue. Amazon les présente dans sa [liste des interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
