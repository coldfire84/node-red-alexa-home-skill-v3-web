---
title: "Termostatos: temperatura e modo"
summary: Defina uma temperatura desejada e um modo, e mostre a temperatura do cômodo.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Tipo de dispositivo:** Termostato/climatização. **Interface:** Termostato. Em um dispositivo novo, Sensor de temperatura é marcado junto para informar a temperatura do cômodo; desmarque-o se o seu termostato não tiver sensor. Adicione Umidade para informar também a umidade; o Google mostra as duas. Escolha os modos que o seu aquecimento tem; Aquecer ou Resfriar é obrigatório. Ative **Informar estado**. Um termostato tem uma única temperatura desejada: termostatos com temperaturas desejadas separadas para aquecer e resfriar não são aceitos.

O Google só mostra a umidade enquanto o termostato informa o modo, a temperatura desejada e a temperatura do cômodo.

```warning
Um termostato em Fahrenheit usado com o Google precisa da versão 0.6.0 dos nós do Node-RED, que identificam os comandos do Google com a escala do dispositivo.
```

## O que você pode falar {#say}

```say
"Alexa, coloque [[device|Termostato do Corredor]] em 21 graus"
"Alexa, aumente a temperatura do [[device|Termostato do Corredor]]"
"Ok Google, coloque [[device|Termostato do Corredor]] no modo aquecer"
```

## O fluxo {#flow}

A função guarda a temperatura desejada e o modo, informa os dois como estado e os passa ao nó debug: troque esse nó pelos nós do seu aquecimento. A linha de baixo informa a temperatura do cômodo a partir de um sensor com Tasmota.

```flow thermostats
```

## Importar {#import}

1. Escolha **Copiar fluxo** e depois, no Node-RED, abra o menu principal e escolha **Import**. Cole e escolha **Import**.
2. Clique duas vezes em cada nó **alexa-smart-home-v3** (e no nó de estado dele), escolha sua conta e seu dispositivo e depois escolha **Done**.
3. Escolha seu broker MQTT em **tele/hall-sensor/SENSOR** e troque pelo tópico do seu sensor.
4. Escolha **Deploy**. Embaixo do nó do dispositivo aparece **connected**.

## O que chega no seu fluxo {#messages}

| Você fala | msg.command | msg.payload |
|---|---|---|
| "coloque em 21 graus" | `SetTargetTemperature` | `21` |
| "aumente a temperatura" (só Alexa) | `AdjustTargetTemperature` | `1` ou `-1` |
| "coloque no modo aquecer" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` ou `ON` (só Google) |

As temperaturas chegam na escala do próprio dispositivo, da Alexa e do Google, com `msg.temperatureScale` definido como `CELSIUS` ou `FAHRENHEIT`. O serviço converte um pedido feito na outra escala, para o meio grau Celsius ou o grau Fahrenheit inteiro mais próximo. Uma temperatura fora do intervalo definido para o dispositivo é recusada antes de chegar ao seu fluxo. Uma mudança também é verificada depois que o serviço sabe a temperatura desejada, então informe-a pelo seu fluxo.

## O modo Ligado {#on}

Ligado é um modo do Google. Quando o Google liga um termostato, o seu fluxo recebe `SetThermostatMode` com `ON`. Para o Google, isso quer dizer "volte ao modo de antes de ser desligado". O nó de estado não aceita `ON` como `thermostatMode`, então não informe esse valor. Volte o seu aquecimento ao último modo e informe esse modo, como `HEAT`. O fluxo acima faz isso.
