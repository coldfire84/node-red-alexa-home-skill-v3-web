---
title: "Termóstatos: temperatura e modo"
summary: Defina uma temperatura pretendida e um modo, e mostre a temperatura da divisão.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Tipo de dispositivo:** Termóstato/climatização. **Interface:** Termóstato (adicione Sensor de temperatura para comunicar a temperatura da divisão). Escolha os modos que o seu aquecimento tem; Aquecer ou Arrefecer é obrigatório. Ative **Informar estado**. Um termóstato tem uma temperatura pretendida: os termóstatos com temperaturas pretendidas separadas para aquecer e arrefecer não são suportados.

```warning
O Google usa sempre graus Celsius, seja qual for a escala definida no dispositivo. Utilize Celsius num termóstato que controle com o Google.
```

## O que pode dizer {#say}

```say
"Alexa, põe [[device|Termóstato do Corredor]] a 21 graus"
"Alexa, aumenta a temperatura de [[device|Termóstato do Corredor]]"
"Ok Google, põe [[device|Termóstato do Corredor]] em aquecimento"
```

## O fluxo {#flow}

A função guarda a temperatura pretendida e o modo, comunica-os como estado e passa-os para o nó debug: substitua-o pelos nós do seu aquecimento. A fila de baixo comunica a temperatura da divisão a partir de um sensor Tasmota.

```flow thermostats
```

## Importar {#import}

1. Escolha **Copiar fluxo** e, a seguir, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Faça duplo clique em cada nó **alexa-smart-home-v3** (e no respetivo nó de estado), escolha a sua conta e o seu dispositivo e depois escolha **Done**.
3. Escolha o seu broker MQTT em **tele/hall-sensor/SENSOR** e altere-o para o tópico do seu sensor.
4. Escolha **Deploy**. Por baixo do nó do dispositivo vê **connected**.

## O que chega ao seu fluxo {#messages}

| Diz | msg.command | msg.payload |
|---|---|---|
| "põe a 21 graus" | `SetTargetTemperature` | `21` |
| "aumenta a temperatura" (só Alexa) | `AdjustTargetTemperature` | `1` ou `-1` |
| "põe em aquecimento" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` ou `ON` (só Google) |

Os comandos de temperatura trazem também `msg.temperatureScale`: `CELSIUS` ou `FAHRENHEIT` da Alexa, sempre `CELSIUS` do Google. Uma temperatura fora do intervalo definido para o dispositivo é recusada antes de chegar ao seu fluxo; as alterações relativas não são verificadas, por isso respeite na função os limites do seu aquecimento.

## O modo Ligado {#on}

Ligado é um modo do Google. Quando o Google liga um termóstato, o seu fluxo recebe `SetThermostatMode` com `ON`. O Google quer dizer "volta ao modo de antes de ser desligado". O nó de estado não aceita `ON` como `thermostatMode`, por isso não o comunique. Volte a pôr o aquecimento no último modo e comunique esse modo, como `HEAT`. O fluxo acima faz isto.
