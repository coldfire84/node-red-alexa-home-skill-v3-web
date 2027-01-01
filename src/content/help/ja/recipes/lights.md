---
title: "照明：オン、オフ、明るさ"
summary: 照明をつけたり消したり、明るさを設定したりして、その状態を Alexa と Google のアプリに表示します。
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**デバイスの種類：** 照明/電球。**インターフェース：** 電源、明るさ。Alexa と Google で使えます。デバイスの **状態を報告** をオンにします。

## 話しかける例 {#say}

```say
「Alexa、[[device]]をつけて」
「OK Google、[[device]]を 40% にして」
「Alexa、[[device]]を暗くして」
```

## フロー {#flow}

function は、各コマンドを Tasmota ファームウェアで動く照明向けのメッセージに変え、MQTT で送ります。別の種類の照明では、function を変更するか、function と MQTT ノードをその照明用のノードに置き換えてください。

```flow lights
```

## インポートする {#import}

1. **フローをコピー** を選び、Node-RED でメインメニューを開いて **Import** を選びます。貼り付けて **Import** を選びます。
2. 各 **alexa-smart-home-v3** ノード（とその状態ノード）をダブルクリックし、アカウントとデバイスを選んで **Done** を選びます。
3. **Send to the light** をダブルクリックし、MQTT ブローカーを選びます。function は、デバイスの名前から作った Tasmota のトピック [[topic]] に送ります。照明が別のトピックを使う場合は、function で変更してください。
4. **Deploy** を選びます。デバイスのノードの下に **connected** と表示されます。

## フローに届くもの {#messages}

| 話しかける言葉 | msg.command | msg.payload |
|---|---|---|
| 「つけて」 | `TurnOn` | `"ON"` |
| 「消して」 | `TurnOff` | `"OFF"` |
| 「40% にして」 | `SetBrightness` | `40` |
| 「明るくして」「暗くして」（Alexa のみ） | `AdjustBrightness` | `25` または `-25` |

どのメッセージにも `msg.name`（デバイスの名前）と `msg.acknowledge` があります。[インターフェースごとのメッセージ](/help/reference/messages) を参照してください。

## 照明の状態を表示する {#state}

フローは各コマンドを状態ノードにも送るので、Alexa と Google のアプリには、照明のオン・オフと設定した明るさが表示されます。「明るくして」や「暗くして」では、状態ノードは最後に報告した明るさに変化量を足します。Node-RED のノードのバージョン 0.6.0 では、デプロイしてもその明るさが保たれ、Node-RED の起動後は、デバイス一覧を取得すると、サービスにある最後の明るさを使います。できるだけ照明の実際の明るさをフローから報告してください（[状態の報告](/help/state/report-state) を参照）。
