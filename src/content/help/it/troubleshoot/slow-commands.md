---
title: I comandi sono lenti o non riescono
summary: Cosa mostra la sezione Attività nella pagina Il mio account e cosa cambiare.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Il mio account** ha una sezione **Attività** con i tuoi ultimi 20 comandi e dove va il tempo di un comando medio. I comandi dovrebbero ricevere risposta entro 1 secondo. Alexa smette di aspettare dopo circa 1,5 secondi e Google Home dopo 2 secondi, quindi una risposta lenta e una non riuscita hanno spesso la stessa causa.

## Dove va il tempo {#parts}

Un comando passa per tre parti:

- **Inoltro di Alexa:** la skill Alexa passa il comando a questo servizio. È una stima, e Google Home non ha un inoltro.
- **Questo servizio:** passa il comando a Node-RED e rimanda indietro la risposta.
- **Il tuo Node-RED e il dispositivo:** da quando il comando lascia questo servizio fino alla risposta del tuo flow. La tua connessione a internet, il tuo flow e il dispositivo rientrano tutti in questa parte.

## Quando la maggior parte del tempo passa in Node-RED {#node-red}

È il caso più comune.

1. **Auto Acknowledge:** se è attivo, il nodo risponde appena arriva il comando. Se è disattivato, la risposta aspetta il tuo flow. Consulta [Confermare i comandi](/help/state/acknowledge).
2. **Passaggi lenti nel flow:** un flow che aspetta il dispositivo, o chiama un altro servizio, prima di rispondere aggiunge quel tempo a ogni comando. Rispondi prima, poi fai la parte lenta.
3. **Connessione:** Node-RED su una connessione congestionata o instabile, o su un computer che va in sospensione, risponde in ritardo. Un Raspberry Pi in Wi-Fi con il risparmio energetico attivo è un esempio comune.

## Esiti nell'elenco {#results}

- **Nessuna risposta in tempo:** il nodo non ha risposto prima che Alexa o Google Home smettessero di aspettare. Controlla che il nodo indichi connected e che il tuo flow risponda.
- **Risposta in ritardo:** una risposta è arrivata dopo che Alexa aveva smesso di aspettare. Alexa aveva già detto che il dispositivo non risponde.
- **Node-RED offline:** Node-RED non era connesso quando è arrivato il comando, quindi il servizio ha risposto subito. Consulta [Il nodo indica "disconnected"](/help/troubleshoot/node-disconnected).
- **Nessun bridge ha questo dispositivo:** Node-RED è online, ma nessuno dei tuoi bridge ha un nodo per questo dispositivo, quindi il servizio ha risposto subito. Aggiungi un nodo per il dispositivo in Node-RED, oppure elimina il dispositivo nella pagina I miei dispositivi.
- **Node-RED non risponde:** diversi comandi di seguito non hanno avuto risposta, quindi il servizio risponde subito per qualche minuto. Riprova una volta al minuto.
- **Dispositivo non trovato:** Alexa o Google Home hanno chiesto un dispositivo che non è più nella pagina I miei dispositivi. Il servizio comunica loro che è stato eliminato. Se Alexa lo mostra ancora, chiedi ad Alexa di cercare i dispositivi.
- **Errore di Node-RED:** il tuo flow ha risposto che il comando non è riuscito.

## Per quanto tempo viene conservato {#history}

I conteggi giornalieri vengono conservati per 30 giorni. Gli ultimi 20 comandi sono tenuti solo in memoria e cancellati quando il servizio si riavvia. Consulta l'[informativa sulla privacy](/privacy#account-history).
