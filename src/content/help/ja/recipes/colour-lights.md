---
title: "カラー照明：色と白の色合い"
summary: 対応する電球で、色や白の色合いを名前で設定します。
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**デバイスの種類：** 照明/電球。**インターフェース：** 電源、明るさ、色、色温度（電球にあるものを選びます）。色温度では、電球が対応する範囲をケルビンで設定します。

## 話しかける例 {#say}

```say
「Alexa、[[device]]を緑にして」
「Alexa、[[device]]を電球色にして」
「OK Google、[[device]]を青にして」
```

## フロー {#flow}

```flow colour-lights
```

## インポートする {#import}

1. **フローをコピー** を選び、Node-RED でメインメニューを開いて **Import** を選びます。貼り付けて **Import** を選びます。
2. 各 **alexa-smart-home-v3** ノード（とその状態ノード）をダブルクリックし、アカウントとデバイスを選んで **Done** を選びます。
3. **Send to the bulb** をダブルクリックし、MQTT ブローカーを選びます。function は、デバイスの名前から作った Tasmota のトピック [[topic]] に送ります。電球が別のトピックを使う場合は、function で変更してください。
4. **Deploy** を選びます。デバイスのノードの下に **connected** と表示されます。

## フローに届くもの {#messages}

| 話しかける言葉 | msg.command | msg.payload |
|---|---|---|
| 「緑にして」 | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| 「電球色にして」 | `SetColorTemperature` | `2200`（ケルビン） |
| 「暖かくして」「白くして」（Alexa のみ） | `DecreaseColorTemperature`、`IncreaseColorTemperature` | msg.command と同じ |

Alexa の名前付きの色合い：電球色 2200、温白色 2700、白 4000、昼白色 5500、昼光色 7000。

```tip
状態として送るのは色か色温度のどちらかにし、1 回の更新で両方を送らないでください。一方がもう一方を置き換えます。
```
