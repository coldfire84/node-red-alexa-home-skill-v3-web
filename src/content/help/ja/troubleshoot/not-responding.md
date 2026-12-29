---
title: "Alexa が「デバイスが応答しません」と言う"
summary: 1 台のデバイスでも、すべてのデバイスでも、順番に確認します。
order: 1
source: 1
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

まず、範囲を絞り込みます。

- **すべてのデバイスが止まりましたか？** アカウントと Node-RED の接続を調べる確認 1〜3 から始めます。
- **1 台だけですか？** そのデバイスのフローを調べる確認 4〜6 から始めます。
- **一度も動いたことがありませんか？** [はじめに](/help/start) を最初からもう一度進めてください。

## 1. ノードは接続されていますか？ {#connected}

Node-RED で、いずれかの **alexa-smart-home-v3** ノードの下を見ます。緑の点と **connected** が表示されているはずです。表示されていない場合は、[ノードに disconnected と表示される](/help/troubleshoot/node-disconnected) を参照してください。

## 2. コマンドは Node-RED に届いていますか？ {#debug}

デバイスの **alexa-smart-home-v3** ノードのあとに **debug** ノードを追加し、メッセージ全体を表示するように設定してデプロイします。もう一度音声コマンドを話しかけ、デバッグサイドバーを確認します。

- メッセージが届いた場合は、サービスとノードは正常に動作しています。確認 4 に進みます。
- メッセージが届かない場合は、確認 3 に進みます。

## 3. アカウントはリンクされていますか？ {#linked}

Alexa アプリまたは Google Home アプリを開き、スキルまたはサービスがまだリンクされているか確認します。パスワードを変更した場合やリンクを解除した場合は、もう一度リンクします：[Alexa を接続する](/help/start/connect-alexa) または [Google Home を接続する](/help/start/connect-google)。

## 4. ノードはコマンドに応答していますか？ {#acknowledge}

**Auto Acknowledge** がオフの場合、フローは 2 秒以内に応答する必要があります。間に合わないと、Alexa はデバイスが応答しないと言います。オンに戻すか、[コマンドに応答する](/help/state/acknowledge) を参照してください。

## 5. 「状態を報告」がオンなのに、状態を送っていませんか？ {#report-state}

**状態を報告** がオンなのにフローが状態を一度も送らないと、Alexa はデバイスが応答しないと表示することがあります。状態を送るか、「状態を報告」をオフにしてください。[状態の報告](/help/state/report-state) を参照してください。

## 6. デバイスの名前や設定を変えましたか？ {#renamed}

Alexa は、保存の数秒後から新しい名前を使います。話しかける名前が **マイデバイス** の名前と一致しているか確認し、古い名前を使っていた定型アクションを更新してください。

## それでも解決しない場合 {#still}

[制限](/help/troubleshoot/limits) に達していないか確認してから、[助けを求める](/help/troubleshoot/asking-for-help) を参照してください。
