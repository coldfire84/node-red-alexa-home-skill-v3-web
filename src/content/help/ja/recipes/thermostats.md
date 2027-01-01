---
title: "サーモスタット：温度とモード"
summary: 目標温度とモードを設定し、室温を表示します。
order: 4
source: 3
related: devices/types, state/report-state, reference/state-messages
---

**デバイスの種類：** サーモスタット/空調。**インターフェース：** サーモスタット（室温と湿度を報告するには温度センサーと湿度も追加します。Google は両方を表示します）。暖房機器にあるモードを選びます。暖房か冷房は必須です。**状態を報告** をオンにします。サーモスタットの目標温度は 1 つです。暖房と冷房で別々の目標温度を持つサーモスタットには対応していません。

Google が湿度を表示するのは、サーモスタットがモード、目標温度、室温を報告している間だけです。

```warning
華氏のサーモスタットを Google で使うには、Google のコマンドにデバイスの単位を付ける、バージョン 0.6.0 の Node-RED のノードが必要です。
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

温度は、Alexa からも Google からもデバイス自体の単位で届き、`msg.temperatureScale` は `CELSIUS` または `FAHRENHEIT` になります。もう一方の単位でのリクエストは、サービスが摂氏なら 0.5 度単位、華氏なら 1 度単位の近い値に変換します。デバイスに設定した範囲を外れる温度は、フローに届く前に断られます。サービスが目標温度を把握すると変更もチェックされるので、フローから目標温度を報告してください。

## オンモード {#on}

オンは Google のモードです。Google がサーモスタットをオンにすると、フローには `ON` の `SetThermostatMode` が届きます。Google の意味は「オフにする前のモードに戻す」です。状態ノードは `thermostatMode` として `ON` を受け付けないので、報告しないでください。暖房機器を最後のモードに戻し、`HEAT` のようにそのモードを報告します。上のフローはそうしています。
