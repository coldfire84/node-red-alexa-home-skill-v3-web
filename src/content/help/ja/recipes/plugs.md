---
title: "プラグとスイッチ：オンとオフ"
summary: スマートプラグやスイッチを操作し、誰かが本体のボタンを押してもアプリの表示を正しく保ちます。
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**デバイスの種類：** スマートプラグ/コンセントまたはスマートスイッチ。**インターフェース：** 電源。Alexa と Google で使えます。デバイスの **状態を報告** をオンにします。

## 話しかける例 {#say}

```say
「Alexa、[[device]]を消して」
「OK Google、[[device]]をつけて」
```

## フロー {#flow}

上の段はプラグにコマンドを送ります。下の段はプラグ自身の報告を購読するので、誰かがプラグのボタンを押したときも、Alexa と Google に新しい状態が表示されます。これをアウトオブバンドの更新と呼びます。

```flow plugs
```

## インポートする {#import}

1. **フローをコピー** を選び、Node-RED でメインメニューを開いて **Import** を選びます。貼り付けて **Import** を選びます。
2. 各 **alexa-smart-home-v3** ノード（とその状態ノード）をダブルクリックし、アカウントとデバイスを選んで **Done** を選びます。
3. 両方の MQTT ノードで MQTT ブローカーを選びます。フローは、デバイスの名前から作った Tasmota のトピック [[topic]] を使います。プラグが別のトピックを使う場合は、function と **mqtt in** ノードで変更してください。
4. **Deploy** を選びます。デバイスのノードの下に **connected** と表示されます。

## フローに届くもの {#messages}

| 話しかける言葉 | msg.command | msg.payload |
|---|---|---|
| 「つけて」 | `TurnOn` | `"ON"` |
| 「消して」 | `TurnOff` | `"OFF"` |
