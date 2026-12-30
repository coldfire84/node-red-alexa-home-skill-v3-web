---
title: Ajouter votre premier appareil
summary: Décrivez un appareil pour qu'Alexa et Google sachent ce qu'il sait faire.
order: 3
step: 2
source: 2
contexts: devices, device-form
---

Sur ce site, un appareil est une description de son nom, de son type et de ce qu'il sait faire. Le vrai appareil reste chez vous et c'est votre flux Node-RED qui le pilote.

1. Ouvrez **Mes appareils** dans le menu en haut de la page et choisissez **Ajouter un appareil**.
2. **Nom** : ce que vous direz, par exemple *Lampe du salon*. Utilisez uniquement des lettres, des chiffres, des espaces et des apostrophes ([nommer les appareils](/help/devices/naming)).
3. **Description** : une courte note pour vous, par exemple *Lampe près du canapé*. Alexa l'affiche dans son application.
4. **Type d'appareil** : choisissez le type le plus proche, par exemple **Lumière / Ampoule** ou **Prise connectée**. Chaque type indique quels assistants le prennent en charge.
5. **Interfaces** : ce que vous voulez piloter. Pour une simple lampe, choisissez **Alimentation** ; ajoutez **Luminosité** si elle est variable.
6. Laissez **Signaler l'état** désactivé pour l'instant. Vous pourrez l'activer plus tard, quand votre flux enverra l'état de l'appareil.
7. Choisissez **Enregistrer**.

```tip
Vous ne savez pas quel type choisir ? [Types d'appareils](/help/devices/types) explique ce que fait chaque type dans Alexa et Google.
```

## Vérifier que tout fonctionne {#check}

L'appareil apparaît dans votre liste sur **Mes appareils**. Une fois Alexa ou Google associé, les appareils nouveaux ou modifiés leur sont envoyés automatiquement en quelques secondes.
