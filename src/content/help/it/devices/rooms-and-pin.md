---
title: Stanze e codici PIN (Google)
summary: Suggerisci una stanza a Google Home, e fai chiedere un PIN prima che Google sblocchi una porta.
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## Suggerimento della stanza {#room}

**Stanza (Google)** nel modulo del dispositivo suggerisce una stanza, come *Cucina*, quando Google Home aggiunge il dispositivo. Puoi comunque spostare il dispositivo in un'altra stanza nell'app Google Home. Alexa non lo usa: inserisci invece il dispositivo in un gruppo nell'app Alexa.

## Codici PIN {#pin}

Attiva **2FA di Google Home** e imposta un PIN perché Google lo chieda prima di eseguire un comando sul dispositivo. Una serratura che controlli con Google deve avere un PIN.

- Google ti chiede il codice di sicurezza e tu pronunci il PIN.
- Alexa non usa questo PIN. Configura i codici vocali per le serrature nell'app Alexa.
- Il PIN resta su questo sito: non viene inviato né a Google né a Node-RED. Il sito lo controlla quando Google richiede un comando.
- Il PIN ha da 4 a 8 cifre. Un PIN impostato prima di questa regola funziona ancora finché non lo cambi.
- Dopo 5 PIN errati per una serratura in 15 minuti, o 20 sul tuo account in un giorno, Google sospende i comandi che richiedono il PIN. I miei dispositivi indica quando funzionano di nuovo. Un nuovo PIN per la serratura toglie subito la sospensione.
