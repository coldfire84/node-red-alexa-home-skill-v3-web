---
title: Home Assistant
summary: Use a Alexa e o Google Home com os dispositivos que você já controla no Home Assistant, por meio do Node-RED e dos nós do Home Assistant.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Se os seus dispositivos já funcionam no [Home Assistant](https://www.home-assistant.io/), o Node-RED pode repassar os comandos de voz a eles. O Node-RED fica no meio: o nó deste serviço recebe um comando, e um nó do Home Assistant o executa. O próprio Home Assistant não se conecta a este serviço.

```note
Você continua adicionando cada dispositivo em **Meus dispositivos** aqui, com o nome que você vai falar. O fluxo liga esse dispositivo a uma entidade do Home Assistant, como `light.lounge_lamp`.
```

## Do que você precisa {#need}

- Node-RED com os nós do Home Assistant. O jeito mais simples é o complemento Node-RED no Home Assistant, que já vem com a conexão ao Home Assistant configurada. Se o Node-RED roda em outro lugar, instale `node-red-contrib-home-assistant-websocket` pela paleta e depois adicione o endereço do seu Home Assistant e um token de acesso de longa duração nas configurações de servidor dele.
- Os nós deste serviço no mesmo Node-RED: veja [Instale os nós do Node-RED](/help/start/install-nodes).
- Um dispositivo aqui para cada entidade que você quer controlar. Este guia usa uma Luz/lâmpada com Energia e Brilho.

## Como o fluxo funciona {#shape}

```diagram
voice | Você fala | "Ok Google, ajuste [[device|Luminária da sala]] para 40 por cento"
workflow | O nó do seu dispositivo | Envia msg.command SetBrightness e msg.payload 40
gear | Uma função | Escolhe a ação do Home Assistant e os dados dela
house | Nó Action | Chama light.turn_on na entidade do Home Assistant
light-bulb | Nó Events: state | Vê a entidade mudar e informa o estado de volta
```

O fluxo tem duas linhas. A linha de cima leva os comandos ao Home Assistant. A linha de baixo observa a entidade, para que os apps da Alexa e do Google também mostrem as mudanças feitas no Home Assistant ou no interruptor.

## Os nós {#nodes}

- **alexa-smart-home-v3**: recebe os comandos do seu dispositivo.
- **function** (Comando para o Home Assistant): transforma cada comando em `msg.payload` com `action` e `data`.
- **Action** (nós do Home Assistant): defina **Entity** como a sua luz, por exemplo `light.lounge_lamp`, e deixe **Action** vazio: a função preenche.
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

A segunda função. O nó **Events: state** coloca o estado, `on` ou `off`, em `msg.payload`, e a entidade inteira em `msg.data.new_state`; o Home Assistant informa o brilho de 0 a 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Monte o fluxo {#build}

1. Coloque um nó **alexa-smart-home-v3**, um nó **function** e um nó **Action** da seção Home Assistant da paleta, e ligue-os em linha.
2. Abaixo deles, coloque um nó **Events: state**, um nó **function** e um nó **alexa-smart-home-v3-state**, e ligue-os em linha.
3. Cole as duas funções acima nos nós function.
4. Clique duas vezes em cada nó deste serviço, escolha sua conta e seu dispositivo e depois escolha **Done**. Nos dois nós do Home Assistant, escolha seu servidor e sua luz.
5. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## Teste {#example}

Diga "Ok Google, ajuste [[device|Luminária da sala]] para 40 por cento".

1. O nó do dispositivo envia `msg.command` `SetBrightness` com `msg.payload` `40`.
2. A função repassa isso ao nó **Action**:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. O Home Assistant liga a luz em 40%, e o estado dela passa a ser `on` com brilho 102.
4. O nó **Events: state** vê a mudança, e a segunda função envia `{ "power": "ON", "brightness": 40 }` ao nó de estado. Os apps da Alexa e do Google mostram a luz ligada em 40%.

```check
Desligue a luz no Home Assistant: em poucos segundos os apps da Alexa e do Google mostram a luz desligada. Se isso não acontecer, confira se os dois nós do Home Assistant usam a mesma entidade e se **Informar estado** está ativado para o dispositivo aqui.
```

## Outras entidades {#other}

Interruptores e tomadas usam `switch.turn_on` e `switch.turn_off`; covers (persianas) usam `cover.set_cover_position` com `position`; entidades de climatização usam `climate.set_temperature` com `temperature`. O Home Assistant lista todas as ações e os dados delas em **Developer tools** e depois **Actions**. Veja [mensagens de estado](/help/reference/state-messages) para os nomes que o nó de estado aceita.
