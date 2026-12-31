---
title: "サーモスタット：温度とモード"
summary: 目標温度とモードを設定し、室温を表示します。
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**デバイスの種類：** サーモスタット/空調。**インターフェース：** サーモスタット（室温を報告するには温度センサーも追加します）。暖房機器にあるモードを選びます。暖房か冷房は必須です。**状態を報告** をオンにします。サーモスタットの目標温度は 1 つです。暖房と冷房で別々の目標温度を持つサーモスタットには対応していません。

```warning
Google は、デバイスに設定した単位にかかわらず、常に摂氏を使います。Google で操作するサーモスタットには摂氏を使ってください。
```

## 話しかける例 {#say}

```say
「Alexa、[[device|廊下のサーモスタット]]を 21 度にして」
「Alexa、[[device|廊下のサーモスタット]]の温度を上げて」
「OK Google、[[device|廊下のサーモスタット]]を暖房にして」
```

## フロー {#flow}

function は目標温度とモードを覚えておき、それを状態として報告し、debug ノードに渡します。debug ノードは、暖房機器用のノードに置き換えてください。下の段は、Tasmota のセンサーから室温を報告します。

```flow thermostats
```

## インポートする {#import}

1. **フローをコピー** を選び、Node-RED でメインメニューを開いて **Import** を選びます。貼り付けて **Import** を選びます。
2. 各 **alexa-smart-home-v3** ノード（とその状態ノード）をダブルクリックし、アカウントとデバイスを選んで **Done** を選びます。
3. **tele/hall-sensor/SENSOR** で MQTT ブローカーを選び、トピックを自分のセンサーのものに変更します。
4. **Deploy** を選びます。デバイスのノードの下に **connected** と表示されます。

## フローに届くもの {#messages}

| 話しかける言葉 | msg.command | msg.payload |
|---|---|---|
| 「21 度にして」 | `SetTargetTemperature` | `21` |
| 「温度を上げて」（Alexa のみ） | `AdjustTargetTemperature` | `1` または `-1` |
| 「暖房にして」 | `SetThermostatMode` | `HEAT`、`COOL`、`AUTO`、`ECO`、`OFF`、または `ON`（Google のみ） |

温度のコマンドには `msg.temperatureScale` もあります。Alexa からは `CELSIUS` または `FAHRENHEIT`、Google からは常に `CELSIUS` です。デバイスに設定した範囲を外れる温度は、フローに届く前に断られます。相対的な変更はチェックされないので、function の中で暖房機器の上限と下限を守ってください。

## オンモード {#on}

オンは Google のモードです。Google がサーモスタットをオンにすると、フローには `ON` の `SetThermostatMode` が届きます。Google の意味は「オフにする前のモードに戻す」です。状態ノードは `thermostatMode` として `ON` を受け付けないので、報告しないでください。暖房機器を最後のモードに戻し、`HEAT` のようにそのモードを報告します。上のフローはそうしています。
