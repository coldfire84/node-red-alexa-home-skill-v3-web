---
title: Dispositivi MQTT e Tasmota
summary: Usa a casa un piccolo broker MQTT per i dispositivi con firmware Tasmota.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Molte ricette di questa guida comunicano tramite MQTT con dispositivi che usano il firmware [Tasmota](https://tasmota.github.io/docs/). Lo stesso vale per [ESPHome](https://esphome.io/) e per un firmware scritto da te. MQTT ha bisogno di un broker nella tua rete di casa: un piccolo programma a cui si connettono sia i dispositivi sia Node-RED.

```warning
I tuoi dispositivi si connettono al tuo broker, mai a questo servizio. Solo i nodi Node-RED si connettono a questo servizio, e gestiscono loro quella connessione. Non inserire la password del tuo account su un dispositivo.
```

## Un broker {#broker}

[Mosquitto](https://mosquitto.org/) è una scelta diffusa. Funziona su un piccolo computer sempre acceso, in Docker o come componente aggiuntivo di Home Assistant. Segui la sua guida di installazione e:

- richiedi nome utente e password (imposta `allow_anonymous false`),
- dai a ogni dispositivo il suo nome utente, così puoi rimuoverne uno senza toccare gli altri,
- tienilo nella rete di casa: non inoltrare la sua porta da internet.

Per impedire a un dispositivo di leggere o modificare i topic di un altro, aggiungi un file ACL (`acl_file` in `mosquitto.conf`, consulta la [documentazione di Mosquitto](https://mosquitto.org/man/mosquitto-conf-5.html)). Dai a Node-RED tutti i topic e a ogni dispositivo solo i suoi:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto legge il file all'avvio, o quando gli chiedi di ricaricarlo.

## Tasmota {#tasmota}

Nella pagina web Tasmota di ogni dispositivo apri **Configuration**, poi **MQTT**, e inserisci l'indirizzo del broker, il nome utente e la password del dispositivo e un topic come `kitchen-plug`. Tasmota resta quindi in ascolto su `cmnd/kitchen-plug/...` e pubblica i suoi messaggi su `stat/kitchen-plug/...` e `tele/kitchen-plug/...`. Consulta la [documentazione MQTT di Tasmota](https://tasmota.github.io/docs/MQTT/).

## In Node-RED {#node-red}

Aggiungi il tuo broker una sola volta in un qualsiasi nodo **mqtt in** o **mqtt out** (il pulsante con la matita accanto a **Server**). Le ricette usano un broker chiamato *Local MQTT broker* su `localhost`: sostituiscilo con il tuo.

## ESPHome e il tuo firmware {#other-firmware}

ESPHome ha un [componente MQTT](https://esphome.io/components/mqtt.html): indicagli l'indirizzo del broker e un nome utente, e pubblica lo stato di ogni entità e ascolta i comandi su topic con il nome del dispositivo. Per il tuo firmware, scegli un topic per i comandi e uno per lo stato per ogni dispositivo. In Node-RED il flow ha la stessa forma delle ricette Tasmota: una function trasforma ogni comando in un messaggio MQTT e un nodo **mqtt in** riporta indietro lo stato del dispositivo.

## Zigbee2MQTT e Home Assistant {#more}

- Dispositivi Zigbee tramite Zigbee2MQTT: consulta [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Dispositivi che controlli già in Home Assistant: consulta [Home Assistant](/help/guides/home-assistant).
