---
title: Zigbee2MQTT
summary: Usa Alexa e Google Home con i dispositivi Zigbee che gestisci con Zigbee2MQTT, tramite i nodi MQTT di Node-RED.
order: 2
source: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) mette ogni dispositivo Zigbee sul broker MQTT di casa tua. Node-RED si connette allo stesso broker, così un flow può trasformare un comando vocale in un messaggio Zigbee2MQTT, e gli aggiornamenti del dispositivo in stato per le app Alexa e Google.

```note
Zigbee2MQTT e i tuoi dispositivi comunicano solo con il tuo broker. I nodi Node-RED sono l'unica parte che si connette a questo servizio.
```

## Cosa ti serve {#need}

- Zigbee2MQTT in esecuzione e connesso a un broker sulla tua rete di casa (vedi [Dispositivi MQTT e Tasmota](/help/guides/mqtt-tasmota) per configurare un broker).
- I nodi di questo servizio in Node-RED: vedi [Installa i nodi Node-RED](/help/start/install-nodes).
- Un dispositivo su questo sito per ogni dispositivo Zigbee che vuoi controllare, con il nome che pronuncerai. Questa guida usa un dispositivo Luce/ lampadina con Accensione e Luminosità.

## Come funziona il flow {#shape}

```diagram
voice | Tu parli | "Alexa, imposta [[device]] al 40 percento"
workflow | Il nodo del tuo dispositivo | Invia msg.command SetBrightness e msg.payload 40
gear | Una function | Crea un messaggio Zigbee2MQTT
broker | mqtt out | Lo pubblica su `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Regola la luce, poi segnala il suo nuovo stato
```

La riga in basso del flow ascolta il topic della luce. Ogni volta che Zigbee2MQTT segnala lo stato della luce, anche dopo che qualcuno ha usato il suo interruttore, il flow invia il nuovo stato al nodo di stato.

## I nodi {#nodes}

- **alexa-smart-home-v3**: riceve i comandi per il tuo dispositivo.
- **function** (Command to Zigbee2MQTT): trasforma ogni comando in un messaggio JSON per il topic `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: lo pubblica sul tuo broker.
- **mqtt in**: ascolta il topic della luce, con l'uscita impostata su un oggetto JSON analizzato.
- **function** (State from Zigbee2MQTT): trasforma il messaggio di stato in `power` e `brightness`.
- **alexa-smart-home-v3-state**: invia quello stato ad Alexa e Google.

## Il flow {#flow}

```flow zigbee2mqtt
```

## Importalo {#import}

1. Scegli **Copia flow**, poi in Node-RED apri il menu principale e scegli **Import**. Incolla e scegli **Import**.
2. Fai doppio clic su ogni nodo **alexa-smart-home-v3** (e sul suo nodo di stato), scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
3. Scegli il tuo broker in entrambi i nodi MQTT. Il flow usa il topic [[topic]], ricavato dal nome del tuo dispositivo. Zigbee2MQTT usa invece il friendly name del dispositivo. Se i due nomi sono diversi, cambia il nome nella prima function e nel nodo **mqtt in**.
4. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Provalo {#example}

Di' "Alexa, imposta [[device]] al 40 percento".

1. Il nodo del dispositivo invia `msg.command` `SetBrightness` con `msg.payload` `40`.
2. La function invia questo al topic `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT regola la luce e pubblica il suo stato su `zigbee2mqtt/[[topic]]`, ad esempio `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. La seconda function invia `{ "power": "ON", "brightness": 40 }` al nodo di stato, e le app Alexa e Google mostrano la luce accesa al 40%.

```check
Apri la barra laterale di debug e aggiungi un nodo **debug** dopo il nodo **mqtt in**. Ogni modifica della luce compare lì. Se non arriva nulla, controlla il friendly name e che entrambi i nodi MQTT usino lo stesso broker di Zigbee2MQTT.
```

## Altri dispositivi Zigbee {#other}

Lo stesso flow funziona per prese, sensori e tende se cambi le due function. Zigbee2MQTT elenca le proprietà di ogni dispositivo nella sua pagina del frontend di Zigbee2MQTT, sotto **Exposes**. Consulta i [messaggi di stato](/help/reference/state-messages) per i nomi accettati dal nodo di stato.
