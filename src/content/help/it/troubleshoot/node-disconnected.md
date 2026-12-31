---
title: "Il nodo indica "disconnected""
summary: Quando Node-RED non riesce a connettersi al servizio.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

I nodi Node-RED si connettono al servizio con il tuo nome utente e la tua password, tramite una connessione cifrata.

1. **Account verificato?** I nodi non possono connettersi finché il tuo indirizzo email non è verificato.
2. **Nome utente e password:** fai doppio clic sul nodo, apri il tuo account con il pulsante con la matita e scegli **Check account**. Ti dice se nome utente e password funzionano e quanti dispositivi ha l'account. Se hai cambiato la password su questo sito, inserisci qui quella nuova.
3. **Nomi host:** lascia **MQTT Hostname** e **Web API Hostname** come sono.
4. **Rete:** Node-RED deve raggiungere internet sulla porta 8883 (MQTT su TLS) e sulla porta 443 (HTTPS). La versione 0.5.0 dei nodi usa solo la porta 8883 e controlla il certificato del server. Se la porta 8883 è bloccata, i nodi non possono connettersi. Le versioni precedenti ripiegavano sulla porta 1883 senza cifratura, la 0.5.0 non lo fa mai.
5. **Versioni:** la versione 0.5.0 dei nodi richiede Node-RED 4.1 o successivo e Node.js 22.9 o successivo. Con versioni più vecchie, resta sulla versione 0.4.
6. **Controlla la password:** apri [/api/v1/devices](/api/v1/devices) nel browser e accedi con il tuo nome utente e la tua password. Dovresti vedere una pagina di testo sui tuoi dispositivi. Se ricevi un errore, [reimposta la password](/lost-password).

Se il servizio rifiuta la connessione, il nodo mostra il motivo sotto di sé, ad esempio "refused: not authorized". Il log di Node-RED mostra cosa fanno i nodi, inclusa la loro versione quando si connettono. Consulta [Chiedere aiuto](/help/troubleshoot/asking-for-help).
