---
title: "« À vérifier » : ce que cela signifie et comment corriger"
summary: Les appareils enregistrés avant les contrôles actuels peuvent nécessiter une modification. Cette page présente chaque problème et sa solution.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Une pastille **À vérifier** à côté d'un appareil dans **Mes appareils** signifie que l'appareil a été enregistré avant que le site ne contrôle les appareils comme il le fait aujourd'hui. La plupart de ces appareils continuent de fonctionner. Certains problèmes empêchent un appareil d'arriver dans Alexa tant que vous ne les avez pas corrigés.

Choisissez la pastille pour ouvrir le formulaire de l'appareil à sa liste de problèmes. Vous pouvez enregistrer d'autres modifications et corriger les problèmes quand vous le souhaitez.

## Nom {#friendlyName}

**Effet :** un nom contenant une ponctuation autre que des apostrophes (par exemple *Lumière #2*) peut ne pas arriver du tout jusqu'à Alexa : l'appareil n'apparaît alors pas dans l'application Alexa.

**Solution :** renommez-le avec uniquement des lettres, des chiffres, des espaces et des apostrophes. Utilisez ensuite le nouveau nom avec Alexa et mettez à jour vos routines. Consultez [Nommer les appareils](/help/devices/naming).

## Description {#description}

**Effet :** Alexa a besoin d'une description de 1 à 128 caractères. Tant que ce n'est pas corrigé, Alexa reçoit une description raccourcie, ou « Device controlled by Node-RED » s'il n'y en a pas.

**Solution :** saisissez une courte description, comme *Lampe près du canapé*.

## Type d'appareil {#displayCategories}

**Effet :** tant que ce n'est pas corrigé, Alexa reçoit le type **Avancé / Autre**, un type que Google ne prend pas en charge.

**Solution :** choisissez le type le plus proche dans la liste.

## Interfaces {#capabilities}

**Effet :** une interface que le site ne connaît pas ne fait rien ; un appareil a besoin d'au moins une interface connue.

**Solution :** choisissez au moins une interface dans la liste.

## Modes du thermostat {#thermostatModes}

**Effet :** tant qu'il n'a ni Chauffage ni Climatisation, Alexa reçoit un thermostat en mode Chauffage.

**Solution :** cochez Chauffage, Climatisation ou les deux.

## Unité de température {#temperatureScale}

**Effet :** tant qu'aucune unité n'est définie, Alexa et Google reçoivent Celsius.

**Solution :** choisissez Celsius ou Fahrenheit.

## Plage de température {#temperatureRange}

**Effet :** Alexa et Google se servent de cette plage pour refuser les réglages en dehors : un minimum supérieur au maximum empêche donc le réglage de fonctionner.

**Solution :** saisissez un minimum inférieur au maximum, ou laissez les deux vides.

## Plage de température de couleur {#colorTemperatureRange}

**Effet :** la plage indique à Alexa et Google quelles nuances de blanc la lumière peut afficher. Les nuances d'Alexa vont de 2200 (blanc chaud) à 7000 (blanc froid).

**Solution :** saisissez des nombres entiers de 1000 à 10000, le minimum inférieur au maximum.

## Vérifier que tout fonctionne {#check}

Après l'enregistrement, la pastille disparaît et l'appareil est renvoyé à Alexa et Google en quelques secondes.
