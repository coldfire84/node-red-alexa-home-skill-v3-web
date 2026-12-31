---
title: "Dispositivos MQTT e Tasmota"
summary: Rode um pequeno broker MQTT em casa para dispositivos com firmware Tasmota.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Muitas receitas desta ajuda falam com dispositivos que rodam o firmware [Tasmota](https://tasmota.github.io/docs/), via MQTT. O mesmo vale para o [ESPHome](https://esphome.io/) e para firmware que você mesmo escreve. O MQTT precisa de um broker na sua rede doméstica: um programa pequeno ao qual os dispositivos e o Node-RED se conectam.

```warning
Seus dispositivos se conectam ao seu próprio broker, nunca a este serviço. Só os nós do Node-RED se conectam a este serviço, e eles cuidam dessa conexão para você. Não coloque a senha da sua conta em um dispositivo.
```

## Um broker {#broker}

O [Mosquitto](https://mosquitto.org/) é uma escolha popular. Ele roda em um computador pequeno sempre ligado, no Docker ou como complemento do Home Assistant. Siga o guia de instalação dele e:

- exija nome de usuário e senha (defina `allow_anonymous false`),
- dê a cada dispositivo um nome de usuário próprio, para poder remover um sem afetar os outros,
- mantenha o broker na sua rede doméstica: não libere a porta dele para a internet.

Para impedir que um dispositivo leia ou altere os tópicos de outro, adicione um arquivo de ACL (`acl_file` no `mosquitto.conf`, veja a [documentação do Mosquitto](https://mosquitto.org/man/mosquitto-conf-5.html)). Dê ao Node-RED todos os tópicos e a cada dispositivo só os seus:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

O Mosquitto lê o arquivo quando inicia, ou quando recebe um pedido para recarregá-lo.

## Tasmota {#tasmota}

Na página web do Tasmota de cada dispositivo, abra **Configuration** e depois **MQTT**, e informe o endereço do seu broker, o nome de usuário e a senha do dispositivo, e um tópico como `kitchen-plug`. O Tasmota passa a escutar em `cmnd/kitchen-plug/...` e a informar em `stat/kitchen-plug/...` e `tele/kitchen-plug/...`. Veja a [documentação de MQTT do Tasmota](https://tasmota.github.io/docs/MQTT/).

## No Node-RED {#node-red}

Adicione seu broker uma vez, em qualquer nó **mqtt in** ou **mqtt out** (o botão de lápis ao lado de **Server**). As receitas usam um broker chamado *Local MQTT broker* em `localhost`: troque pelo seu.

## ESPHome e firmware próprio {#other-firmware}

O ESPHome tem um [componente MQTT](https://esphome.io/components/mqtt.html): informe o endereço do seu broker e um nome de usuário, e ele publica o estado de cada entidade e escuta comandos em tópicos com o nome do dispositivo. No seu próprio firmware, escolha um tópico de comando e um tópico de estado por dispositivo. No Node-RED, o fluxo tem o mesmo formato das receitas com Tasmota: uma função transforma cada comando em uma mensagem MQTT, e um nó **mqtt in** devolve o estado do dispositivo.

## Zigbee2MQTT e Home Assistant {#more}

- Dispositivos Zigbee via Zigbee2MQTT: veja [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Dispositivos que você já controla no Home Assistant: veja [Home Assistant](/help/guides/home-assistant).
