---
title: "Alexa dice "il dispositivo non risponde""
summary: I controlli in ordine, per un dispositivo o per tutti.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Prima restringi il problema.

- **Si sono fermati tutti i dispositivi?** Parti dai controlli da 1 a 3, per l'account e la connessione di Node-RED.
- **Un solo dispositivo?** Parti dai controlli da 4 a 7, per il flow di quel dispositivo.
- **Non ha mai funzionato?** Ripercorri [Per iniziare](/help/start) dall'inizio.

## 1. Controlla che il nodo sia connesso {#connected}

In Node-RED guarda sotto un qualsiasi nodo **alexa-smart-home-v3**. Dovrebbe indicare **connected** con un punto verde. Se non è così, consulta [Il nodo indica "disconnected"](/help/troubleshoot/node-disconnected).

## 2. Controlla che il comando arrivi a Node-RED {#debug}

Aggiungi un nodo **debug** dopo il nodo **alexa-smart-home-v3** del dispositivo, impostalo per mostrare il messaggio completo ed esegui il Deploy. Ripeti il comando vocale e osserva la barra laterale di debug.

- Se arriva un messaggio, il servizio e il nodo funzionano. Passa al controllo 4.
- Se non arriva nessun messaggio, passa al controllo 3.

## 3. Controlla che l'account sia collegato {#linked}

Apri l'app Alexa o Google Home e controlla che la skill o il servizio sia ancora collegato. Se hai cambiato la password o rimosso i collegamenti, collega di nuovo: [Collega Alexa](/help/start/connect-alexa) o [Collega Google Home](/help/start/connect-google).

## 4. Controlla che il nodo confermi il comando {#acknowledge}

Con **Auto Acknowledge** disattivato, il tuo flow deve rispondere entro 1 secondo. Alexa smette di aspettare dopo circa 1,5 secondi e Google dopo 2 secondi, e poi dicono che il dispositivo non risponde. Riattivalo, oppure consulta [Confermare i comandi](/help/state/acknowledge).

## 5. Controlla l'impostazione Segnala stato {#report-state}

Se **Segnala stato** è attivo ma il tuo flow non invia mai lo stato, Alexa potrebbe mostrare il dispositivo come non raggiungibile. Invia lo stato, oppure disattiva Segnala stato. Consulta [Segnalare lo stato](/help/state/report-state).

## 6. Controlla il nome del dispositivo {#renamed}

Alexa usa il nuovo nome pochi secondi dopo il salvataggio. Controlla che il nome che pronunci corrisponda a quello in **I miei dispositivi**, e aggiorna le routine che usavano quello vecchio.

## 7. Controlla il tuo broker MQTT {#local-broker}

Se i tuoi dispositivi usano MQTT, il broker nella tua rete di casa (ad esempio Mosquitto) deve essere in funzione. Se è fermo, il comando arriva a Node-RED ma non al dispositivo. Guarda sotto i tuoi nodi **mqtt in** e **mqtt out**: indicano **connected** finché il broker è attivo.

## Se non funziona ancora {#still}

Leggi il log di Node-RED. I nodi vi scrivono cosa fanno, con avvisi che dicono cosa è andato storto. Lo trovi nel terminale in cui gira Node-RED; con Docker, esegui `docker logs -f` con il nome del tuo container Node-RED.

Controlla se hai raggiunto un [limite](/help/troubleshoot/limits), poi consulta [Chiedere aiuto](/help/troubleshoot/asking-for-help).
