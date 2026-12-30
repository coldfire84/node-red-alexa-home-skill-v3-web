---
title: "Tipos de dispositivo e o que cada assistente aceita"
summary: Escolha o tipo e as interfaces certos e veja o que a Alexa e o Google fazem com eles.
order: 1
source: 2
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Cada dispositivo tem um **tipo de dispositivo** (o que ele é) e uma ou mais **interfaces** (o que ele faz). O tipo define o ícone e as palavras que os assistentes entendem. As interfaces definem quais comandos chegam ao seu fluxo.

A Alexa recebe todas as interfaces. O Google recebe as interfaces que têm um recurso equivalente no Google, e só para os tipos de dispositivo que ele aceita. Você não precisa de dispositivos separados para a Alexa e o Google.

## Tipos de dispositivo {#types}

| Tipo de dispositivo | Alexa | Google | Bom para |
|---|---|---|---|
| Luz/lâmpada | Sim | Sim | Luminárias, lâmpadas, fitas de LED |
| Tomada inteligente | Sim | Sim | Qualquer coisa ligada na tomada: ventiladores, aquecedores, chaleiras |
| Interruptor inteligente | Sim | Sim | Interruptores de parede e relés |
| Ventilador | Sim | Sim | Ventiladores com velocidades |
| Persiana interna, Persiana externa | Sim | Sim | Persianas, cortinas, toldos |
| Termostato/climatização | Sim | Sim | Aquecimento, ar-condicionado |
| Fechadura inteligente | Sim | Sim | Fechaduras de porta |
| Atividade/cena | Sim | Sim | Vários dispositivos de uma vez ("noite de cinema") |
| Multimídia | Sim | Sim | TVs, players de mídia, receivers |
| Alto-falante | Sim | Sim | Amplificadores e caixas de som |
| Sensor de contato | Sim | Não | Portas e janelas |
| Sensor de movimento | Sim | Não | Detectores de movimento |
| Sensor de temperatura | Sim | Não | Temperatura do cômodo ou externa |
| Avançado/outro | Sim | Não | Qualquer outra coisa (só Alexa) |

## Interfaces {#interfaces}

| Interface | O que você pode falar | Alexa | Google |
|---|---|---|---|
| Energia | "Ligue Luz da Cozinha" | Sim | Sim |
| Brilho | "Coloque Luz da Sala em 50%", "Diminua Luz da Sala" | Sim | Definir um nível |
| Cor | "Deixe Luz da Sala verde" | Sim | Sim |
| Temperatura de cor | "Deixe Luz da Sala em branco quente", "Deixe mais fria" | Sim | Definir um tom |
| Porcentagem | "Coloque Ventilador do Quarto em 50%" | Sim | Não |
| Intervalo | "Abra Persiana da Cozinha", "Coloque a velocidade do ventilador em 3" | Sim | Persianas, ventiladores e termostatos |
| Termostato | "Coloque Termostato em 21 graus" | Sim | Sim |
| Fechadura | "Tranque Porta da Frente" | Sim | Sim, com PIN opcional |
| Cena | "Ligue Noite de Cinema" | Sim | Sim |
| Entrada | "Mude a entrada do Receiver para HDMI 1" | Sim | Não passa para o Node-RED |
| Canal | "Mude para o canal 101 na TV da Sala" | Sim | Não passa para o Node-RED |
| Reprodução | "Pause TV da Cozinha" | Sim | Não |
| Alto-falante | "Coloque o volume do Receiver em 50" | Sim | Só volume |
| Alto-falante (básico) | "Aumente o volume do Receiver" | Sim | Não |
| Sensor de contato | "Janela da Cozinha está aberta?" | Sim | Não |
| Sensor de movimento | Inicia uma rotina da Alexa | Sim | Não |
| Sensor de temperatura | "Qual é a temperatura na Sala?" | Sim | Não |

"Não passa para o Node-RED": o serviço recebe esses comandos do Google, mas os nós atuais do Node-RED (versão 0.4.68) não os passam para o seu fluxo e mostram um aviso "Google Assistant command unsupported!". Use a Alexa para esses comandos.

## Bom saber {#notes}

- **Termostatos** precisam do modo Aquecer ou Resfriar (a Alexa exige um deles). O Google sempre usa graus Celsius, seja qual for a escala definida, então use Celsius em um termostato controlado pelo Google.
- **Intervalo** vai de 0 (fechada) a 100 (aberta) para persianas, e de 0 a 10 para outros dispositivos, com baixo (1), médio (5) e alto (10).
- **Temperatura de cor** precisa de um intervalo em kelvin inteiros, de 1000 a 10000. Os tons com nome da Alexa vão de 2200 (branco quente) a 7000 (branco frio).
- **Sensores** não recebem comandos. Ative Informar estado e envie o estado deles pelo seu fluxo.
- Os recursos da Alexa variam por país e idioma. A Amazon mostra quais são na [lista de interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
