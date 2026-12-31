---
title: Installa i nodi Node-RED
summary: Aggiungi i nodi a Node-RED e accedi con il tuo account.
order: 4
step: 3
source: 3
contexts: linking
---

## Installa {#install}

1. In Node-RED apri il menu principale (le tre linee in alto a destra) e scegli **Manage palette**.
2. Apri la scheda **Install** e cerca `node-red-contrib-alexa-smart-home`.
3. Scegli **Install**. I nodi compaiono nella palette, nel gruppo **alexa**.

La versione 0.5.0 dei nodi richiede Node-RED 4.1 o successivo e Node.js 22.9 o successivo.

Puoi anche installarli da un terminale. Esegui `npm install node-red-contrib-alexa-smart-home` nella cartella utente di Node-RED (di solito `~/.node-red`, oppure `/data` nel container Docker di Node-RED), poi riavvia Node-RED.

![La palette di Node-RED: ricerca e installazione dei nodi](/static/help/install-nodes.webp)

## Accedi {#sign-in}

1. Trascina un nodo **alexa-smart-home-v3** nell'area di lavoro e fai doppio clic su di esso.
2. Accanto a **Account**, scegli il pulsante con la matita per aggiungere un account.
3. Inserisci il tuo nome utente [[username]] e la password di questo sito. Scegli **Check account** per verificarli: mostra quanti dispositivi ha il tuo account. Poi scegli **Add**.
4. Scegli il tuo dispositivo dall'elenco **Device**. Se lo hai appena aggiunto, usa il pulsante di aggiornamento accanto all'elenco.
5. Scegli **Done**, poi **Deploy**.

![Le impostazioni dell'account del nodo, con i campi nome utente e password](/static/help/account-config.webp)

```tip
Lascia **MQTT Hostname** e **Web API Hostname** come sono. Aggiungi il tuo account una sola volta e lo usi in ogni flow.
```

```warning
Proteggi l'editor di Node-RED con una password, come spiega [Proteggere Node-RED](https://nodered.org/docs/user-guide/runtime/securing-node-red), e non inoltrare la sua porta (1880) da internet. Chiunque possa aprire l'editor può controllare i tuoi dispositivi.
```

## Verifica che funzioni {#check}

Sotto il nodo vedi un punto verde e **connected**. Se indica **disconnected**, consulta [Il nodo indica disconnected](/help/troubleshoot/node-disconnected).

## Aggiornare {#update}

1. In Node-RED, apri il menu principale e scegli **Manage palette**.
2. Nella scheda **Nodes**, trova `node-red-contrib-alexa-smart-home` e scegli **update to** con il nuovo numero di versione.
3. Riavvia Node-RED quando te lo chiede. La nuova versione è attiva dopo il riavvio.

Quando Node-RED si riconnette, **I miei dispositivi** mostra la nuova versione sotto **Estensione**.
