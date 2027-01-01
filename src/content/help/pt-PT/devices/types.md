---
title: Tipos de dispositivo e o que cada assistente suporta
summary: Escolha o tipo e as interfaces certos, e veja o que a Alexa e o Google fazem com eles.
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Cada dispositivo tem um **tipo de dispositivo** (o que é) e uma ou mais **interfaces** (o que consegue fazer). O tipo define o ícone e as palavras que os assistentes entendem. As interfaces definem que comandos chegam ao seu fluxo.

A Alexa recebe todas as interfaces. O Google recebe as interfaces que têm uma funcionalidade correspondente no Google, e só nos tipos de dispositivo que o Google suporta. Não precisa de dispositivos separados para a Alexa e para o Google.

## Tipos de dispositivo {#types}

| Tipo de dispositivo | Alexa | Google | Indicado para |
|---|---|---|---|
| Luz/lâmpada | Sim | Sim | Candeeiros, lâmpadas, fitas LED |
| Tomada inteligente | Sim | Sim | Tudo o que está ligado à tomada: ventoinhas, aquecedores, chaleiras |
| Interruptor inteligente | Sim | Sim | Interruptores de parede e relés |
| Ventilador | Sim | Sim | Ventoinhas com velocidades |
| Estore de interior, Estore de exterior | Sim | Sim | Estores, cortinas, toldos |
| Termóstato/climatização | Sim | Sim | Aquecimento, ar condicionado |
| Fechadura inteligente | Sim | Sim | Fechaduras de portas |
| Atividade/cena | Sim | Sim | Vários dispositivos de uma vez ("noite de cinema") |
| Multimédia | Sim | Sim | Televisores, leitores multimédia, recetores |
| Altifalante | Sim | Sim | Amplificadores e colunas |
| Sensor de contacto | Sim | Sim | Portas e janelas |
| Sensor de movimento | Sim | Sim | Detetores de movimento |
| Sensor de temperatura/humidade | Sim | Sim | Temperatura e humidade da divisão ou do exterior |
| Avançado/outro | Sim | Não | Qualquer outra coisa (só Alexa) |

## Interfaces {#interfaces}

| Interface | O que pode dizer | Alexa | Google |
|---|---|---|---|
| Energia | "Liga a Luz da Cozinha" | Sim | Sim |
| Brilho | "Põe a Luz da Sala a 50%", "Diminui a Luz da Sala" | Sim | Definir um nível |
| Cor | "Põe a Luz da Sala verde" | Sim | Sim |
| Temperatura de cor | "Põe a Luz da Sala em branco quente", "Torna-a mais fria" | Sim | Definir um tom |
| Percentagem | "Põe a Ventoinha do Quarto a 50%" | Sim | Não |
| Intervalo | "Abre o Estore da Cozinha", "Põe a velocidade da ventoinha a 3" | Sim | Estores, ventoinhas e termóstatos |
| Termóstato | "Põe o Termóstato a 21 graus" | Sim | Sim |
| Fechadura | "Tranca a Porta da Rua" | Sim | Sim, com um PIN opcional |
| Cena | "Liga Noite de Cinema" | Ligar, e desligar quando assinalado | Ligar, e desligar quando assinalado |
| Entrada | "Muda a entrada do Recetor AV para HDMI 1" | Sim | Sim |
| Canal | "Muda para o canal 101 na Televisão da Sala" | Sim | Por número |
| Reprodução | "Pausa a Televisão da Cozinha" | Sim | Pausar, retomar, parar, seguinte, anterior |
| Altifalante | "Põe o volume do Recetor AV a 50" | Sim | Volume e silêncio |
| Altifalante (básico) | "Aumenta o volume do Recetor AV" | Sim | Aumentar e diminuir o volume, silêncio |
| Sensor de contacto | "A Janela da Cozinha está aberta?" | Sim | Sim |
| Sensor de movimento | Inicia uma rotina da Alexa | Sim | Apresentado na aplicação Google Home |
| Sensor de temperatura | "Qual é a temperatura na Sala?" | Sim | Sim |
| Sensor de humidade | Apresentada com o dispositivo; a Alexa não indica pedidos de voz para ela | Sim | Sim |

A versão 0.5.0 dos nós do Node-RED passa para o seu fluxo todos os comandos desta tabela, venham do assistente que vierem. Consulte as [mensagens de cada interface](/help/reference/messages) para ver o que chega. Os nomes das entradas estão em [Televisores e recetores](/help/recipes/locks-scenes-media#inputs).

## A ter em conta {#notes}

- Os **termóstatos** têm uma temperatura pretendida. Os termóstatos com temperaturas pretendidas separadas para aquecer e arrefecer não são suportados. Precisam do modo Aquecer ou Arrefecer (a Alexa exige um deles). As temperaturas chegam ao seu fluxo na escala do próprio dispositivo, tanto da Alexa como do Google. Um termóstato em Fahrenheit utilizado com o Google precisa da versão 0.6.0 dos nós do Node-RED.
- **Intervalo** vai de 0 (fechado) a 100 (aberto) nos estores, e de 0 a 10 nos outros dispositivos, com baixo (1), médio (5) e alto (10).
- **Temperatura de cor** precisa de um intervalo em kelvin inteiros de 1000 a 10000. Os tons com nome da Alexa vão de 2200 (branco quente) a 7000 (branco frio).
- **Mostrar como cortina no Google Home** (em Estore de interior) envia o estore à Google como cortina, que aceita os mesmos comandos. A Alexa continua a receber um estore.
- O **Altifalante (básico)** não pode ser definido para um volume. A Alexa e o Google aumentam-no ou diminuem-no por passos.
- **Pode ser desligada** (em Atividade/cena) permite dizer "desliga" a uma cena. Consulte [desligar uma cena](/help/recipes/locks-scenes-media#scene-off).
- O **Altifalante (básico)** com o Google, e **Pode ser desligada**, precisam da versão 0.5.0 dos nós do Node-RED. São disponibilizados quando o serviço tiver visto na sua conta um bridge com essa versão, e nenhum mais antigo.
- Os **sensores** não recebem comandos. Ative Informar estado e envie o respetivo estado a partir do seu fluxo. O Google mostra um sensor depois de o serviço enviar a sua lista de dispositivos ao Google, e a leitura depois de o seu fluxo comunicar uma.
- O intervalo de temperaturas de um termóstato também é enviado ao Google, por isso o Google só propõe temperaturas dentro dele.
- **Humidade** pode ser adicionada a um sensor de temperatura ou a um termóstato. Precisa da versão 0.6.0 dos nós do Node-RED, que enviam `humidity` para o serviço.
- As funcionalidades da Alexa variam consoante o país e o idioma. A Amazon indica-as na sua [lista de interfaces](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nomes na documentação da Alexa e do Google {#names}

A Amazon e o Google têm cada um o seu próprio nome para cada interface. Use estes nomes para as procurar na documentação para programadores da [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) e do [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Interface | Interface da Alexa | Trait do Google |
|---|---|---|
| Energia | `Alexa.PowerController` | `OnOff` |
| Brilho | `Alexa.BrightnessController` | `Brightness` |
| Cor | `Alexa.ColorController` | `ColorSetting` |
| Temperatura de cor | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Percentagem | `Alexa.PercentageController` | nenhum |
| Intervalo | `Alexa.RangeController` | `OpenClose` (estores), `FanSpeed` (ventoinhas e termóstatos) |
| Termóstato | `Alexa.ThermostatController`, uma temperatura pretendida | `TemperatureSetting` |
| Fechadura | `Alexa.LockController` | `LockUnlock` |
| Cena | `Alexa.SceneController` | `Scene` |
| Entrada | `Alexa.InputController` | `InputSelector` |
| Canal | `Alexa.ChannelController` | `Channel` |
| Reprodução | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Altifalante | `Alexa.Speaker` | `Volume` |
| Altifalante (básico) | `Alexa.StepSpeaker` | `Volume` (num só sentido, sem nível de volume) |
| Sensor de contacto | `Alexa.ContactSensor` | `OpenClose` |
| Sensor de movimento | `Alexa.MotionSensor` | `OccupancySensing` |
| Sensor de temperatura | `Alexa.TemperatureSensor` | `TemperatureSetting` (temperatura da divisão) |
| Sensor de humidade | `Alexa.HumiditySensor` | `HumiditySetting` (sensores), `TemperatureSetting` (termóstatos) |
