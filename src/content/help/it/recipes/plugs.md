---
title: "Prese e interruttori: accensione e spegnimento"
summary: Controlla una presa o un interruttore smart, e mantieni aggiornate le app quando qualcuno preme il suo pulsante.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Tipo di dispositivo:** Presa smart o Interruttore smart. **Interfaccia:** Accensione. Funziona con Alexa e Google. Attiva **Segnala stato** per il dispositivo.

## Cosa puoi dire {#say}

```say
"Alexa, spegni [[device]]"
"Hey Google, accendi [[device]]"
```

## Il flow {#flow}

La riga in alto invia i comandi alla presa. La riga in basso ascolta i messaggi della presa stessa: quando qualcuno preme il pulsante sulla presa, anche Alexa e Google mostrano il nuovo stato. Questo si chiama aggiornamento fuori banda.

```flow plugs
```

## Importalo {#import}

1. Scegli **Copia flow**, poi in Node-RED apri il menu principale e scegli **Import**. Incolla e scegli **Import**.
2. Fai doppio clic su ogni nodo **alexa-smart-home-v3** (e sul suo nodo di stato), scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
3. Scegli il tuo broker MQTT in entrambi i nodi MQTT. Il flow usa il topic Tasmota [[topic]], ricavato dal nome del tuo dispositivo. Se la tua presa usa un altro topic, cambialo nella function e nel nodo **mqtt in**.
4. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Cosa arriva nel tuo flow {#messages}

| Dici | msg.command | msg.payload |
|---|---|---|
| "accendi" | `TurnOn` | `"ON"` |
| "spegni" | `TurnOff` | `"OFF"` |
