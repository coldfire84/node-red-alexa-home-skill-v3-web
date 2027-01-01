---
title: "Tipos de dispositivo e o que cada assistente aceita"
summary: Escolha o tipo e as interfaces certos e veja o que a Alexa e o Google fazem com eles.
order: 1
source: 7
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
| Sensor de contato | Sim | Sim | Portas e janelas |
| Sensor de movimento | Sim | Sim | Detectores de movimento |
| Sensor de temperatura/umidade | Sim | Sim | Temperatura e umidade do cômodo ou externas |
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
| Cena | "Ligue Noite de Cinema" | Ligar, e desligar quando marcado | Ligar, e desligar quando marcado |
| Entrada | "Mude a entrada do Receiver para HDMI 1" | Sim | Sim |
| Canal | "Mude para o canal 101 na TV da Sala" | Sim | Por número |
| Reprodução | "Pause TV da Cozinha" | Sim | Pausar, retomar, parar, próxima, anterior |
| Alto-falante | "Coloque o volume do Receiver em 50" | Sim | Volume e mudo |
| Alto-falante (básico) | "Aumente o volume do Receiver" | Sim | Aumentar e diminuir o volume, mudo |
| Sensor de contato | "Janela da Cozinha está aberta?" | Sim | Sim |
| Sensor de movimento | Inicia uma rotina da Alexa | Sim | Aparece no app Google Home |
| Sensor de temperatura | "Qual é a temperatura na Sala?" | Sim | Sim |
| Sensor de umidade | Aparece junto com o dispositivo; a Alexa não lista nenhum pedido de voz para ele | Sim | Sim |

A versão 0.5.0 dos nós do Node-RED passa para o seu fluxo todos os comandos desta tabela, venham do assistente que vierem. Veja as [mensagens de cada interface](/help/reference/messages) para saber o que chega. Os nomes das entradas estão em [TVs e receivers](/help/recipes/locks-scenes-media#inputs).

## Bom saber {#notes}

- **Termostatos** têm uma única temperatura desejada. Termostatos com temperaturas desejadas separadas para aquecer e resfriar não são aceitos. Eles precisam do modo Aquecer ou Resfriar (a Alexa exige um deles). As temperaturas chegam ao seu fluxo na escala do próprio dispositivo, tanto da Alexa quanto do Google. Um termostato em Fahrenheit usado com o Google precisa da versão 0.6.0 dos nós do Node-RED.
- **Intervalo** vai de 0 (fechada) a 100 (aberta) para persianas, e de 0 a 10 para outros dispositivos, com baixo (1), médio (5) e alto (10).
- **Mostrar como cortina no Google Home** (em Persiana interna) envia a persiana ao Google como cortina, que aceita os mesmos comandos. A Alexa continua recebendo uma persiana.
- **Temperatura de cor** precisa de um intervalo em kelvin inteiros, de 1000 a 10000. Os tons com nome da Alexa vão de 2200 (branco quente) a 7000 (branco frio).
- **Alto-falante (básico)** não pode ser definido para um volume. A Alexa e o Google aumentam ou diminuem o volume em passos.
- **Pode ser desligada** (em Atividade/cena) permite dizer "desligue" para uma cena. Veja [desligar uma cena](/help/recipes/locks-scenes-media#scene-off).
- **Alto-falante (básico)** com o Google, e **Pode ser desligada**, precisam da versão 0.5.0 dos nós do Node-RED. Eles aparecem quando o serviço já viu na sua conta um bridge com essa versão, e nenhum mais antigo.
- **Sensores** não recebem comandos. Ative Informar estado e envie o estado deles pelo seu fluxo. O Google mostra um sensor depois que o serviço envia a sua lista de dispositivos ao Google, e a leitura dele depois que o seu fluxo informa uma.
- A faixa de temperatura de um termostato também é enviada ao Google, então o Google só oferece temperaturas dentro dela.
- **Umidade** pode ser adicionada a um sensor de temperatura ou a um termostato. Precisa da versão 0.6.0 dos nós do Node-RED, que enviam `humidity` ao serviço.
- Os recursos da Alexa variam por país e idioma. A Amazon mostra quais são na [lista de interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nomes na documentação da Alexa e do Google {#names}

A Amazon e o Google têm cada um o seu próprio nome para cada interface. Use esses nomes para procurá-las na documentação para desenvolvedores da [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) e do [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Interface | Interface da Alexa | Trait do Google |
|---|---|---|
| Energia | `Alexa.PowerController` | `OnOff` |
| Brilho | `Alexa.BrightnessController` | `Brightness` |
| Cor | `Alexa.ColorController` | `ColorSetting` |
| Temperatura de cor | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Porcentagem | `Alexa.PercentageController` | nenhum |
| Intervalo | `Alexa.RangeController` | `OpenClose` (persianas), `FanSpeed` (ventiladores e termostatos) |
| Termostato | `Alexa.ThermostatController`, uma única temperatura desejada | `TemperatureSetting` |
| Fechadura | `Alexa.LockController` | `LockUnlock` |
| Cena | `Alexa.SceneController` | `Scene` |
| Entrada | `Alexa.InputController` | `InputSelector` |
| Canal | `Alexa.ChannelController` | `Channel` |
| Reprodução | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Alto-falante | `Alexa.Speaker` | `Volume` |
| Alto-falante (básico) | `Alexa.StepSpeaker` | `Volume` (em um só sentido, sem nível de volume) |
| Sensor de contato | `Alexa.ContactSensor` | `OpenClose` |
| Sensor de movimento | `Alexa.MotionSensor` | `OccupancySensing` |
| Sensor de temperatura | `Alexa.TemperatureSensor` | `TemperatureSetting` (temperatura do cômodo) |
| Sensor de umidade | `Alexa.HumiditySensor` | `HumiditySetting` (sensores), `TemperatureSetting` (termostatos) |
