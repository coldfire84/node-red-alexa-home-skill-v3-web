---
title: Home Assistant
summary: Utilize a Alexa e o Google Home com os dispositivos que já controla no Home Assistant, através do Node-RED e dos nós do Home Assistant.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Se os seus dispositivos já funcionam no [Home Assistant](https://www.home-assistant.io/), o Node-RED pode passar-lhes os comandos de voz. O Node-RED fica no meio: o nó deste serviço recebe um comando, e um nó do Home Assistant executa-o. O próprio Home Assistant não se liga a este serviço.

```note
Continua a adicionar cada dispositivo aqui em **Os meus dispositivos**, com o nome que vai dizer. O fluxo associa esse dispositivo a uma entidade do Home Assistant, como `light.lounge_lamp`.
```

## O que é necessário {#need}

- Node-RED com os nós do Home Assistant. A forma mais simples é o extra Node-RED no Home Assistant, que já traz a ligação ao Home Assistant configurada. Se o Node-RED for executado noutro local, instale `node-red-contrib-home-assistant-websocket` a partir da paleta e, a seguir, adicione o endereço do seu Home Assistant e um token de acesso de longa duração às definições de servidor.
- Os nós deste serviço no mesmo Node-RED: consulte [Instale os nós do Node-RED](/help/start/install-nodes).
- Um dispositivo aqui para cada entidade que pretende controlar. Este guia utiliza uma Luz/lâmpada com Energia e Brilho.

## Como funciona o fluxo {#shape}

```diagram
voice | Fala | "Ok Google, põe [[device|Candeeiro da sala]] a 40 por cento"
workflow | O nó do seu dispositivo | Envia msg.command SetBrightness e msg.payload 40
gear | Uma função | Escolhe a ação do Home Assistant e os respetivos dados
house | Nó Action | Chama light.turn_on na entidade do Home Assistant
light-bulb | Nó Events: state | Deteta a alteração da entidade e comunica o estado de volta
```

O fluxo tem duas filas. A fila de cima leva os comandos ao Home Assistant. A fila de baixo observa a entidade, para que as aplicações da Alexa e do Google também mostrem as alterações feitas no Home Assistant ou no interruptor.

## Os nós {#nodes}

- **alexa-smart-home-v3**: recebe os comandos do seu dispositivo.
- **function** (Comando para o Home Assistant): transforma cada comando em `msg.payload` com `action` e `data`.
- **Action** (nós do Home Assistant): defina **Entity** como a sua luz, por exemplo `light.lounge_lamp`, e deixe **Action** vazio: é a função que o preenche.
- **Events: state** (nós do Home Assistant): defina **Entity** como a mesma luz.
- **function** (Estado do Home Assistant): transforma o estado da entidade em `power` e `brightness`.
- **alexa-smart-home-v3-state**: envia esse estado para a Alexa e o Google.

A primeira função:

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

A segunda função. O nó **Events: state** coloca o estado, `on` ou `off`, em `msg.payload`, e a entidade completa em `msg.data.new_state`; o Home Assistant indica o brilho de 0 a 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Criar o fluxo {#build}

1. Coloque um nó **alexa-smart-home-v3**, um nó **function** e um nó **Action** da secção Home Assistant da paleta, e ligue-os em fila.
2. Por baixo deles, coloque um nó **Events: state**, um nó **function** e um nó **alexa-smart-home-v3-state**, e ligue-os em fila.
3. Cole as duas funções acima nos nós function.
4. Faça duplo clique em cada nó deste serviço, escolha a sua conta e o seu dispositivo e depois escolha **Done**. Nos dois nós do Home Assistant, escolha o seu servidor e a sua luz.
5. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## Experimentar {#example}

Diga "Ok Google, põe [[device|Candeeiro da sala]] a 40 por cento".

1. O nó do dispositivo envia `msg.command` `SetBrightness` com `msg.payload` `40`.
2. A função passa isto ao nó **Action**:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. O Home Assistant liga a luz a 40%, e o estado passa a `on` com um brilho de 102.
4. O nó **Events: state** deteta a alteração, e a segunda função envia `{ "power": "ON", "brightness": 40 }` para o nó de estado. As aplicações da Alexa e do Google mostram a luz ligada a 40%.

```check
Desligue a luz no Home Assistant: em poucos segundos, as aplicações da Alexa e do Google mostram-na desligada. Se não mostrarem, verifique se os dois nós do Home Assistant utilizam a mesma entidade e se **Informar estado** está ativado para o dispositivo aqui.
```

## Outras entidades {#other}

Interruptores e tomadas utilizam `switch.turn_on` e `switch.turn_off`; covers (estores) utilizam `cover.set_cover_position` com `position`; as entidades de climatização utilizam `climate.set_temperature` com `temperature`. O Home Assistant lista todas as ações e os respetivos dados em **Developer tools** e depois **Actions**. Consulte [mensagens de estado](/help/reference/state-messages) para ver os nomes que o nó de estado aceita.
