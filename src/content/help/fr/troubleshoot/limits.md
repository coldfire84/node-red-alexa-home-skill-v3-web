---
title: Vous avez atteint une limite
summary: Les limites par compte et par appareil, et quand elles sont réinitialisées.
order: 5
source: 2
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Les limites protègent le service et le gardent rapide et fiable pour tout le monde. Il est très peu probable que vous les atteigniez au quotidien. Vous pourriez les atteindre pendant des tests.

| Quoi | Limite |
|---|---|
| Appareils par compte | 300, le maximum qu'Alexa autorise |
| Demandes d'état Alexa (par exemple un appareil ouvert dans l'application Alexa) | 250 par appareil et par heure |
| Requêtes Google (commandes et état) | 1 000 par compte et par heure |
| Association de la skill Alexa | 20 par compte et par heure |

Les commandes ne comptent pas dans la limite des demandes d'état Alexa. La connexion, l'inscription et d'autres pages ont aussi des limites par adresse, pour se protéger des abus.

## Quand vous en atteignez une {#reached}

- **Demandes d'état Alexa :** l'application Alexa ne peut plus afficher l'état de cet appareil jusqu'à la fin de l'heure. La barre latérale de debug de Node-RED affiche un avertissement. Ne laissez pas l'application Alexa ouverte longtemps sur un appareil.
- **Requêtes Google :** Google est refusé jusqu'à la fin de l'heure.
- **Association :** attendez une heure avant d'associer à nouveau.

Les limites peuvent changer sans préavis.
