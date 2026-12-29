---
title: Zigbee2MQTT
summary: Utilize a Alexa e o Google Home com os dispositivos Zigbee que gere através do Zigbee2MQTT, com os nós MQTT do Node-RED.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

O [Zigbee2MQTT](https://www.zigbee2mqtt.io/) coloca cada dispositivo Zigbee no broker MQTT da sua casa. O Node-RED liga-se ao mesmo broker, por isso um fluxo pode transformar um comando de voz numa mensagem do Zigbee2MQTT, e as atualizações do dispositivo em estado para as aplicações da Alexa e do Google.

```note
O Zigbee2MQTT e os seus dispositivos só comunicam com o seu próprio broker. Os nós do Node-RED são a única parte que se liga a este serviço.
```

## O que é necessário {#need}

- O Zigbee2MQTT em execução e ligado a um broker na sua rede doméstica (consulte [Dispositivos MQTT e Tasmota](/help/guides/mqtt-tasmota) para configurar um broker).
- Os nós deste serviço no Node-RED: consulte [Instale os nós do Node-RED](/help/start/install-nodes).
- Um dispositivo aqui para cada dispositivo Zigbee que pretende controlar, com o nome que vai dizer. Este guia utiliza uma Luz/lâmpada com Energia e Brilho.

## Como funciona o fluxo {#shape}

```diagram
voice | Fala | "Alexa, põe [[device]] a 40 por cento"
workflow | O nó do seu dispositivo | Envia msg.command SetBrightness e msg.payload 40
gear | Uma função | Cria uma mensagem do Zigbee2MQTT
broker | mqtt out | Publica-a em `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Ajusta a luz e, a seguir, comunica o novo estado
```

A fila de baixo do fluxo escuta o tópico da própria luz. Sempre que o Zigbee2MQTT comunica o estado da luz, também depois de alguém usar o interruptor, o fluxo envia o novo estado para o nó de estado.

## Os nós {#nodes}

- **alexa-smart-home-v3**: recebe os comandos do seu dispositivo.
- **function** (Comando para o Zigbee2MQTT): transforma cada comando numa mensagem JSON para o tópico `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publica-a no seu broker.
- **mqtt in**: escuta o tópico da luz, com a saída definida como um objeto JSON interpretado.
- **function** (Estado do Zigbee2MQTT): transforma o relatório em `power` e `brightness`.
- **alexa-smart-home-v3-state**: envia esse estado para a Alexa e o Google.

## O fluxo {#flow}

```flow zigbee2mqtt
```

## Importar {#import}

1. Escolha **Copiar fluxo** e, a seguir, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Faça duplo clique em cada nó **alexa-smart-home-v3** (e no respetivo nó de estado), escolha a sua conta e o seu dispositivo e depois escolha **Done**.
3. Escolha o seu broker nos dois nós MQTT. O fluxo utiliza o tópico [[topic]], criado a partir do nome do seu dispositivo. O Zigbee2MQTT utiliza, em vez disso, o friendly name do dispositivo. Se os dois nomes forem diferentes, altere o nome na primeira função e no nó **mqtt in**.
4. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## Experimentar {#example}

Diga "Alexa, põe [[device]] a 40 por cento".

1. O nó do dispositivo envia `msg.command` `SetBrightness` com `msg.payload` `40`.
2. A função envia isto para o tópico `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. O Zigbee2MQTT ajusta a luz e publica o estado em `zigbee2mqtt/[[topic]]`, por exemplo `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. A segunda função envia `{ "power": "ON", "brightness": 40 }` para o nó de estado, e as aplicações da Alexa e do Google mostram a luz ligada a 40%.

```check
Abra a barra lateral de depuração e adicione um nó **debug** a seguir ao nó **mqtt in**. Cada alteração da luz aparece aí. Se não chegar nada, verifique o friendly name e se os dois nós MQTT utilizam o mesmo broker que o Zigbee2MQTT.
```

## Outros dispositivos Zigbee {#other}

O mesmo fluxo funciona para tomadas, sensores e estores se alterar as duas funções. O Zigbee2MQTT lista as propriedades de cada dispositivo na respetiva página do frontend do Zigbee2MQTT, em **Exposes**. Consulte [mensagens de estado](/help/reference/state-messages) para ver os nomes que o nó de estado aceita.
