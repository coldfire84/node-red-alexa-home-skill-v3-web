---
title: Dispositivos MQTT e Tasmota
summary: Tenha em casa um pequeno broker MQTT para dispositivos com firmware Tasmota.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Muitas receitas desta ajuda comunicam por MQTT com dispositivos que usam o firmware [Tasmota](https://tasmota.github.io/docs/). O mesmo funciona com o [ESPHome](https://esphome.io/) e com firmware escrito por si. O MQTT precisa de um broker na sua rede doméstica: um pequeno programa ao qual se ligam tanto os dispositivos como o Node-RED.

```warning
Os seus dispositivos ligam-se ao seu próprio broker, nunca a este serviço. Só os nós do Node-RED se ligam a este serviço, e são eles que tratam dessa ligação. Não coloque a palavra-passe da sua conta num dispositivo.
```

## Um broker {#broker}

O [Mosquitto](https://mosquitto.org/) é uma escolha popular. Funciona num pequeno computador sempre ligado, em Docker ou como extra do Home Assistant. Siga o respetivo guia de instalação e:

- exija nome de utilizador e palavra-passe (defina `allow_anonymous false`),
- dê a cada dispositivo o seu próprio nome de utilizador, para poder remover um sem afetar os outros,
- mantenha-o na sua rede doméstica: não reencaminhe a porta dele a partir da internet.

Para impedir que um dispositivo leia ou altere os tópicos de outro, adicione um ficheiro ACL (`acl_file` em `mosquitto.conf`, consulte a [documentação do Mosquitto](https://mosquitto.org/man/mosquitto-conf-5.html)). Dê ao Node-RED todos os tópicos e a cada dispositivo apenas os seus:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

O Mosquitto lê o ficheiro quando arranca, ou quando lhe é pedido que o recarregue.

## Tasmota {#tasmota}

Na página web do Tasmota de cada dispositivo, abra **Configuration** e depois **MQTT**, e introduza o endereço do seu broker, o nome de utilizador e a palavra-passe do dispositivo, e um tópico como `kitchen-plug`. O Tasmota passa então a escutar em `cmnd/kitchen-plug/...` e a comunicar em `stat/kitchen-plug/...` e `tele/kitchen-plug/...`. Consulte a [documentação MQTT do Tasmota](https://tasmota.github.io/docs/MQTT/).

## No Node-RED {#node-red}

Adicione o seu broker uma vez em qualquer nó **mqtt in** ou **mqtt out** (o botão do lápis junto a **Server**). As receitas usam um broker chamado *Local MQTT broker* em `localhost`: altere-o para o seu.

## ESPHome e firmware próprio {#other-firmware}

O ESPHome tem um [componente MQTT](https://esphome.io/components/mqtt.html): indique-lhe o endereço do seu broker e um nome de utilizador, e ele publica o estado de cada entidade e escuta comandos em tópicos com o nome do dispositivo. Para firmware próprio, escolha um tópico de comandos e um tópico de estado por dispositivo. No Node-RED, o fluxo tem a mesma estrutura das receitas do Tasmota: uma função transforma cada comando numa mensagem MQTT, e um nó **mqtt in** devolve o estado do dispositivo.

## Zigbee2MQTT e Home Assistant {#more}

- Dispositivos Zigbee através do Zigbee2MQTT: consulte [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Dispositivos que já controla no Home Assistant: consulte [Home Assistant](/help/guides/home-assistant).
