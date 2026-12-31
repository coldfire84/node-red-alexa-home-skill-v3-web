---
title: Appareils MQTT et Tasmota
summary: Faites tourner un petit broker MQTT chez vous pour les appareils sous firmware Tasmota.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

De nombreuses recettes de cette aide communiquent en MQTT avec des appareils qui utilisent le firmware [Tasmota](https://tasmota.github.io/docs/). Cela fonctionne aussi avec [ESPHome](https://esphome.io/) et avec un firmware que vous écrivez vous-même. MQTT a besoin d'un broker sur votre réseau domestique : un petit programme auquel se connectent à la fois les appareils et Node-RED.

```warning
Vos appareils se connectent à votre propre broker, jamais à ce service. Seuls les nœuds Node-RED se connectent à ce service, et ils gèrent cette connexion pour vous. Ne mettez pas le mot de passe de votre compte sur un appareil.
```

## Un broker {#broker}

[Mosquitto](https://mosquitto.org/) est un choix courant. Il fonctionne sur un petit ordinateur toujours allumé, dans Docker ou en module complémentaire de Home Assistant. Suivez son propre guide d'installation, et :

- exigez un nom d'utilisateur et un mot de passe (réglez `allow_anonymous false`),
- donnez à chaque appareil son propre nom d'utilisateur, pour pouvoir en retirer un sans toucher aux autres,
- gardez-le sur votre réseau domestique : ne redirigez pas son port depuis Internet.

Pour empêcher un appareil de lire ou de modifier les topics d'un autre, ajoutez un fichier ACL (`acl_file` dans `mosquitto.conf`, voir la [documentation de Mosquitto](https://mosquitto.org/man/mosquitto-conf-5.html)). Donnez à Node-RED tous les topics et à chaque appareil uniquement les siens :

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto lit le fichier au démarrage, ou quand on lui demande de le recharger.

## Tasmota {#tasmota}

Sur la page web Tasmota de chaque appareil, ouvrez **Configuration**, puis **MQTT**, et saisissez l'adresse de votre broker, le nom d'utilisateur et le mot de passe de l'appareil, et un topic comme `kitchen-plug`. Tasmota écoute alors sur `cmnd/kitchen-plug/...` et publie ses rapports sur `stat/kitchen-plug/...` et `tele/kitchen-plug/...`. Consultez la [documentation MQTT de Tasmota](https://tasmota.github.io/docs/MQTT/).

## Dans Node-RED {#node-red}

Ajoutez votre broker une seule fois dans n'importe quel nœud **mqtt in** ou **mqtt out** (le bouton crayon à côté de **Server**). Les recettes utilisent un broker appelé *Local MQTT broker* sur `localhost` : remplacez-le par le vôtre.

## ESPHome et votre propre firmware {#other-firmware}

ESPHome a un [composant MQTT](https://esphome.io/components/mqtt.html) : donnez-lui l'adresse de votre broker et un nom d'utilisateur, et il publie l'état de chaque entité et écoute les commandes sur des topics portant le nom de l'appareil. Pour votre propre firmware, choisissez un topic de commande et un topic d'état par appareil. Dans Node-RED, le flux a la même forme que les recettes Tasmota : une fonction transforme chaque commande en message MQTT, et un nœud **mqtt in** renvoie l'état de l'appareil.

## Zigbee2MQTT et Home Assistant {#more}

- Appareils Zigbee via Zigbee2MQTT : voir [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Appareils que vous pilotez déjà dans Home Assistant : voir [Home Assistant](/help/guides/home-assistant).
