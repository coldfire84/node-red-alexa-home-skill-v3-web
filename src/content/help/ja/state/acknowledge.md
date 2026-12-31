---
title: "コマンドに応答する"
summary: コマンドが成功したとみなすのではなく、成功したかどうかを Alexa と Google に伝えます。
order: 2
source: 2
related: state/report-state, reference/node-settings
---

**alexa-smart-home-v3** ノードは、追加した時点で **Auto Acknowledge** がオンになっています。この場合、ノードはすぐに Alexa または Google にコマンドが成功したと伝えます。ほとんどのフローではこれで問題ありません。

## 先に確認する {#manual}

デバイスが本当に指示どおりに動いたかを確認したい場合（ガレージのドアなど）は、**Auto Acknowledge** をオフにして、自分で応答します。

1. **alexa-smart-home-v3** ノードからのメッセージを、自分のノードに通します。元のメッセージは残しておいてください。隠しフィールド（`msg._messageId`、`msg._endpointId`、`msg._confId`）でコマンドを識別します。
2. 成功したら `msg.acknowledge` を `true` に、失敗したら `false` にします。
3. それを **alexa-smart-home-v3-resp** ノードに送ります。

```warning
コマンドから 1 秒以内に応答してください。Alexa は約 1.5 秒、Google は 2 秒で待つのをやめ、デバイスが応答しないと言います。遅れた応答を受け取ったレスポンスノードは、Node-RED に警告を表示します。
```

Auto Acknowledge がオフのとき、メッセージは `msg.acknowledge` が `false` の状態で届きます。状態ノードに届く前にも `true` にしておかないと、状態が報告されません。
