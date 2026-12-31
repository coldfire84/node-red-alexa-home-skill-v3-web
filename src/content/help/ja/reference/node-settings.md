---
title: "ノードの設定"
summary: アカウント、コマンド、状態、レスポンスの各ノードの設定。
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

パッケージ `node-red-contrib-alexa-smart-home` は 4 つのノードを追加します。このページはバージョン 0.5.0 について説明しています。このバージョンには Node-RED 4.1 以降と Node.js 22.9 以降が必要です。各ノードの編集ダイアログの下部にバージョンが表示されます。

| ノード | 役割 | 設定 |
|---|---|---|
| Account（設定ノード） | サービスにサインインします | Username、Password、MQTT Hostname と Web API Hostname（そのままにします） |
| alexa-smart-home-v3 | デバイスへの各コマンドをフローに送ります | Account、Device、Auto Acknowledge、Topic（`msg.topic` にコピーされます） |
| alexa-smart-home-v3-state | デバイスの状態を報告します | Account、Device |
| alexa-smart-home-v3-resp | Auto Acknowledge がオフのときにコマンドに応答します | なし |

- アカウントは一度追加すれば、すべてのフローで使えます。
- アカウントの設定にある **Check account** で、デプロイする前にユーザー名とパスワードをテストできます。アカウントにあるデバイスの数か、サインインに失敗した理由が表示されます。
- デバイスごとに、コマンドノードと状態ノードを 1 つずつ使います。
- **Device** の一覧は、アカウントを選ぶと読み込まれます。このサイトでデバイスを追加したら、一覧の横にある更新ボタンを使うと表示されます。
- 各ノードの下には **connected** または **disconnected** と表示されます。

バージョン 0.5.0 には、Context Store の設定も、一覧にあるデバイスの状態だけを送る設定もありません。ノードは各デバイスの最後の状態をメモリーに保持し、アカウントにあるデバイスの状態だけを送ります。古いバージョンで作ったフローもそのまま動きます。
