---
title: "Alexa が「デバイスが応答しません」と言う"
summary: 1 台のデバイスでも、すべてのデバイスでも、順番に確認します。
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

まず、範囲を絞り込みます。

- **すべてのデバイスが止まりましたか？** アカウントと Node-RED の接続を調べる確認 1〜3 から始めます。
- **1 台だけですか？** そのデバイスのフローを調べる確認 4〜7 から始めます。
- **一度も動いたことがありませんか？** [はじめに](/help/start) を最初からもう一度進めてください。

## 1. ノードの接続を確認する {#connected}

Node-RED で、いずれかの **alexa-smart-home-v3** ノードの下を見ます。緑の点と **connected** が表示されているはずです。表示されていない場合は、[ノードに disconnected と表示される](/help/troubleshoot/node-disconnected) を参照してください。

## 2. コマンドが Node-RED に届くか確認する {#debug}

デバイスの **alexa-smart-home-v3** ノードのあとに **debug** ノードを追加し、メッセージ全体を表示するように設定してデプロイします。もう一度音声コマンドを話しかけ、デバッグサイドバーを確認します。

- メッセージが届いた場合は、サービスとノードは正常に動作しています。確認 4 に進みます。
- メッセージが届かない場合は、確認 3 に進みます。

## 3. アカウントのリンクを確認する {#linked}

Alexa アプリまたは Google Home アプリを開き、スキルまたはサービスがまだリンクされているか確認します。パスワードを変更した場合やリンクを解除した場合は、もう一度リンクします：[Alexa を接続する](/help/start/connect-alexa) または [Google Home を接続する](/help/start/connect-google)。

## 4. ノードがコマンドに応答するか確認する {#acknowledge}

**Auto Acknowledge** がオフの場合、フローは 1 秒以内に応答する必要があります。Alexa は約 1.5 秒、Google は 2 秒で待つのをやめ、デバイスが応答しないと言います。オンに戻すか、[コマンドに応答する](/help/state/acknowledge) を参照してください。

## 5. 「状態を報告」の設定を確認する {#report-state}

**状態を報告** がオンなのにフローが状態を一度も送らないと、Alexa はデバイスが応答しないと表示することがあります。状態を送るか、「状態を報告」をオフにしてください。[状態の報告](/help/state/report-state) を参照してください。

## 6. デバイスの名前を確認する {#renamed}

Alexa は、保存の数秒後から新しい名前を使います。話しかける名前が **マイデバイス** の名前と一致しているか確認し、古い名前を使っていた定型アクションを更新してください。

## 7. 自分の MQTT ブローカーを確認する {#local-broker}

デバイスが MQTT を使っている場合、家のネットワーク上のブローカー（Mosquitto など）が動いている必要があります。止まっていると、コマンドは Node-RED には届いてもデバイスには届きません。**mqtt in** と **mqtt out** ノードの下を見てください。ブローカーが動いている間は **connected** と表示されます。

## それでも解決しない場合 {#still}

Node-RED のログを読んでください。ノードは自分の動作をそこに書き、何がうまくいかなかったかを警告で伝えます。ログは Node-RED を動かしているターミナルにあります。Docker の場合は、Node-RED のコンテナー名を付けて `docker logs -f` を実行します。

[制限](/help/troubleshoot/limits) に達していないか確認してから、[助けを求める](/help/troubleshoot/asking-for-help) を参照してください。
