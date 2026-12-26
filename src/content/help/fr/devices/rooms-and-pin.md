---
title: Pièces et codes PIN (Google)
summary: Suggérez une pièce à Google Home, et faites demander un code PIN avant que Google déverrouille une porte.
order: 4
source: 1
contexts: device-form
related: devices/types, start/connect-google
---

## Indication de pièce {#room}

**Pièce (indication Google)** dans le formulaire de l'appareil suggère une pièce, comme *Cuisine*, quand Google Home ajoute l'appareil. Vous pouvez toujours déplacer l'appareil dans une autre pièce dans l'application Google Home. Alexa ne l'utilise pas : placez plutôt l'appareil dans un groupe dans l'application Alexa.

## Codes PIN {#pin}

Activez **2FA Google Home** et définissez un code PIN pour que Google le demande avant d'exécuter une commande sur l'appareil. Une serrure que vous pilotez avec Google doit avoir un code PIN.

- Google vous demande votre code de sécurité, et vous dites le code PIN.
- Alexa n'utilise pas ce code PIN. Configurez des codes vocaux pour les serrures dans l'application Alexa.
- Le code PIN reste sur ce site : il n'est envoyé ni à Google ni à Node-RED. Le site le vérifie quand Google demande une commande.
