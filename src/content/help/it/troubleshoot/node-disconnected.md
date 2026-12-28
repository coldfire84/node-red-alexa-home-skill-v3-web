---
title: "Il nodo indica "disconnected""
summary: Quando Node-RED non riesce a connettersi al servizio.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

I nodi Node-RED si connettono al servizio con il tuo nome utente e la tua password, tramite una connessione cifrata.

1. **Account verificato?** I nodi non possono connettersi finché il tuo indirizzo email non è verificato.
2. **Nome utente e password:** fai doppio clic sul nodo, apri il tuo account con il pulsante con la matita e inseriscili di nuovo. Se hai cambiato la password su questo sito, inserisci qui quella nuova.
3. **Nomi host:** lascia **MQTT Hostname** e **Web API Hostname** come sono.
4. **Rete:** Node-RED deve raggiungere internet sulla porta 8883 (MQTT su TLS) e sulla porta 443 (HTTPS). Se la porta 8883 è bloccata, la versione 0.4.68 dei nodi ripiega sulla porta 1883 senza cifratura. Per mantenere la connessione cifrata, consenti la 8883 e blocca la 1883.
5. **Controlla la password:** apri [/api/v1/devices](/api/v1/devices) nel browser e accedi con il tuo nome utente e la tua password. Dovresti vedere una pagina di testo sui tuoi dispositivi. Se ricevi un errore, [reimposta la password](/lost-password).

Il log di Node-RED mostra cosa fanno i nodi, inclusa la loro versione. Consulta [Chiedere aiuto](/help/troubleshoot/asking-for-help).
