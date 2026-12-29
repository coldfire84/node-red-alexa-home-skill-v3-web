---
title: Zigbee2MQTT
summary: Use a Alexa e o Google Home com dispositivos Zigbee que você usa pelo Zigbee2MQTT, com os nós MQTT do Node-RED.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

O [Zigbee2MQTT](https://www.zigbee2mqtt.io/) coloca cada dispositivo Zigbee no broker MQTT da sua casa. O Node-RED se conecta ao mesmo broker, então um fluxo pode transformar um comando de voz em uma mensagem do Zigbee2MQTT, e as atualizações do dispositivo em estado para os apps da Alexa e do Google.

```note
O Zigbee2MQTT e os seus dispositivos só conversam com o seu próprio broker. Os nós do Node-RED são a única parte que se conecta a este serviço.
```

## Do que você precisa {#need}

- O Zigbee2MQTT rodando e conectado a um broker na sua rede doméstica (veja [Dispositivos MQTT e Tasmota](/help/guides/mqtt-tasmota) para configurar um broker).
- Os nós deste serviço no Node-RED: veja [Instale os nós do Node-RED](/help/start/install-nodes).
- Um dispositivo aqui para cada dispositivo Zigbee que você quer controlar, com o nome que você vai falar. Este guia usa uma Luz/lâmpada com Energia e Brilho.

## Como o fluxo funciona {#shape}

```diagram
voice | Você fala | "Alexa, coloque [[device]] em 40 por cento"
workflow | O nó do seu dispositivo | Envia msg.command SetBrightness e msg.payload 40
gear | Uma função | Monta uma mensagem do Zigbee2MQTT
broker | mqtt out | Publica a mensagem em `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Ajusta a luz e depois informa o novo estado
```

A linha de baixo do fluxo escuta o tópico da própria luz. Sempre que o Zigbee2MQTT informa o estado da luz, inclusive depois que alguém usa o interruptor dela, o fluxo envia o novo estado ao nó de estado.

## Os nós {#nodes}

- **alexa-smart-home-v3**: recebe os comandos do seu dispositivo.
- **function** (Comando para o Zigbee2MQTT): transforma cada comando em uma mensagem JSON para o tópico `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publica a mensagem no seu broker.
- **mqtt in**: escuta o tópico da luz, com a saída definida como um objeto JSON já interpretado.
- **function** (Estado do Zigbee2MQTT): transforma o relatório em `power` e `brightness`.
- **alexa-smart-home-v3-state**: envia esse estado para a Alexa e o Google.

## O fluxo {#flow}

```flow zigbee2mqtt
```

## Importar {#import}

1. Escolha **Copiar fluxo** e depois, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Clique duas vezes em cada nó **alexa-smart-home-v3** (e no nó de estado dele), escolha sua conta e seu dispositivo e depois escolha **Done**.
3. Escolha seu broker nos dois nós MQTT. O fluxo usa o tópico [[topic]], criado a partir do nome do seu dispositivo. O Zigbee2MQTT usa o friendly name do dispositivo. Se os dois nomes forem diferentes, troque o nome na primeira função e no nó **mqtt in**.
4. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## Teste {#example}

Diga "Alexa, coloque [[device]] em 40 por cento".

1. O nó do dispositivo envia `msg.command` `SetBrightness` com `msg.payload` `40`.
2. A função envia isto para o tópico `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. O Zigbee2MQTT ajusta a luz e publica o estado dela em `zigbee2mqtt/[[topic]]`, por exemplo `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. A segunda função envia `{ "power": "ON", "brightness": 40 }` ao nó de estado, e os apps da Alexa e do Google mostram a luz ligada em 40%.

```check
Abra a barra lateral de depuração e adicione um nó **debug** depois do nó **mqtt in**. Cada mudança da luz aparece ali. Se nada chegar, confira o friendly name e se os dois nós MQTT usam o mesmo broker que o Zigbee2MQTT.
```

## Outros dispositivos Zigbee {#other}

O mesmo fluxo funciona para tomadas, sensores e persianas se você mudar as duas funções. O Zigbee2MQTT lista as propriedades de cada dispositivo na página dele no frontend do Zigbee2MQTT, em **Exposes**. Veja [mensagens de estado](/help/reference/state-messages) para os nomes que o nó de estado aceita.
