---
title: Zigbee2MQTT
summary: Zigbee2MQTT で動かしている Zigbee デバイスを、Node-RED の MQTT ノードを使って Alexa と Google Home で使います。
order: 2
source: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) は、各 Zigbee デバイスを家の MQTT ブローカーに載せます。Node-RED も同じブローカーに接続するので、フローで音声コマンドを Zigbee2MQTT のメッセージに変え、デバイスの更新を Alexa と Google のアプリ向けの状態に変えられます。

```note
Zigbee2MQTT とデバイスがやり取りするのは、あなた自身のブローカーだけです。このサービスに接続するのは Node-RED のノードだけです。
```

## 必要なもの {#need}

- 家のネットワーク上のブローカーに接続して動いている Zigbee2MQTT（ブローカーの準備は [MQTT デバイスと Tasmota](/help/guides/mqtt-tasmota) を参照してください）。
- Node-RED に、このサービスのノード：[Node-RED のノードをインストールする](/help/start/install-nodes) を参照してください。
- 操作したい Zigbee デバイスごとに、呼びかけるときの名前を付けたこのサイトのデバイス。このガイドでは、電源と明るさを持つ照明/電球を使います。

## フローのしくみ {#shape}

```diagram
voice | あなたが話す | 「Alexa、[[device]]を40%にして」
workflow | デバイスのノード | msg.command SetBrightness と msg.payload 40 を送ります
gear | function | Zigbee2MQTT のメッセージを作ります
broker | mqtt out | `zigbee2mqtt/[[topic]]/set` に発行します
light-bulb | Zigbee2MQTT | 照明を設定し、新しい状態を報告します
```

フローの下の段は、照明自身のトピックを購読します。Zigbee2MQTT が照明の状態を報告するたびに（誰かがスイッチを使ったあとも含めて）、フローは新しい状態を状態ノードに送ります。

## ノード {#nodes}

- **alexa-smart-home-v3**：デバイスへのコマンドを受け取ります。
- **function**（Command to Zigbee2MQTT）：各コマンドを、トピック `zigbee2mqtt/[[topic]]/set` 向けの JSON メッセージに変えます。
- **mqtt out**：それをブローカーに発行します。
- **mqtt in**：照明のトピックを購読します。出力は、解析済みの JSON オブジェクトに設定します。
- **function**（State from Zigbee2MQTT）：報告を `power` と `brightness` に変えます。
- **alexa-smart-home-v3-state**：その状態を Alexa と Google に送ります。

## フロー {#flow}

```flow zigbee2mqtt
```

## インポートする {#import}

1. **フローをコピー** を選び、Node-RED でメインメニューを開いて **Import** を選びます。貼り付けて **Import** を選びます。
2. 各 **alexa-smart-home-v3** ノード（とその状態ノード）をダブルクリックし、アカウントとデバイスを選んで **Done** を選びます。
3. 両方の MQTT ノードでブローカーを選びます。フローは、デバイスの名前から作ったトピック [[topic]] を使います。Zigbee2MQTT はデバイスのフレンドリーネームを使います。2 つの名前が異なる場合は、1 つ目の function と **mqtt in** ノードの名前を変更してください。
4. **Deploy** を選びます。デバイスのノードの下に **connected** と表示されます。

## 試してみる {#example}

「Alexa、[[device]]を40%にして」と話しかけます。

1. デバイスのノードが、`msg.command` `SetBrightness` と `msg.payload` `40` を送ります。
2. function が次の内容をトピック `zigbee2mqtt/[[topic]]/set` に送ります：

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT が照明を設定し、その状態を `zigbee2mqtt/[[topic]]` に発行します。例：`{ "state": "ON", "brightness": 102, "linkquality": 120 }`。
4. 2 つ目の function が `{ "power": "ON", "brightness": 40 }` を状態ノードに送り、Alexa と Google のアプリに、照明が 40% で点いていると表示されます。

```check
デバッグサイドバーを開き、**mqtt in** ノードのあとに **debug** ノードを追加します。照明が変わるたびに、そこに表示されます。何も届かない場合は、フレンドリーネームと、両方の MQTT ノードが Zigbee2MQTT と同じブローカーを使っていることを確認してください。
```

## そのほかの Zigbee デバイス {#other}

プラグ、センサー、ブラインドも、2 つの function を変えれば同じフローで動きます。Zigbee2MQTT は、各デバイスのプロパティを Zigbee2MQTT のフロントエンドのデバイスページにある **Exposes** に一覧表示します。状態ノードが受け付ける名前は [状態メッセージ](/help/reference/state-messages) を参照してください。
