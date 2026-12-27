---
title: Come funziona
summary: Cosa succede tra "Alexa, accendi la lampada" e il tuo flow Node-RED.
order: 1
source: 2
---

Questo sito collega Alexa e Google Home al tuo Node-RED. Qui descrivi i tuoi dispositivi, colleghi il tuo account Alexa o Google, e Node-RED riceve ogni comando come un messaggio a cui il tuo flow può rispondere.

```sources
```

```diagram
voice | Tu parli | "Alexa, accendi la lampada"
cloud | Alexa o Google | Invia il comando a questo sito
server | Questo sito | Lo passa al tuo Node-RED tramite una connessione sicura
workflow | Il tuo flow | Riceve msg.command e msg.payload
light-bulb | Il tuo dispositivo | Si accende, poi il tuo flow può segnalarne il nuovo stato
```

## Cosa ti serve {#what-you-need}

- Node-RED, su un server di casa, un piccolo computer a scheda singola o qualsiasi computer che resta acceso.
- L'app Alexa o l'app Google Home sul telefono.
- Qualcosa da controllare: prese smart, luci o qualsiasi cosa con cui Node-RED possa comunicare. Per iniziare non ti serve nessun hardware: il tuo primo flow mostra solo il comando in Node-RED.

## I passaggi {#steps}

1. Crea e verifica il tuo account.
2. Aggiungi il tuo primo dispositivo su questo sito.
3. Installa i nodi Node-RED e accedi con il tuo account.
4. Collega Alexa, oppure Google Home, o entrambi.
5. Crea il tuo primo flow e prova un comando vocale.

Ogni passaggio richiede pochi minuti. Puoi aggiungere l'altro assistente in qualsiasi momento.
