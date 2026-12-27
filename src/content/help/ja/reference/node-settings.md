---
title: "ノードの設定"
summary: アカウント、コマンド、状態、レスポンスの各ノードの設定。
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

パッケージ `node-red-contrib-alexa-smart-home` は 4 つのノードを追加します。このページはバージョン 0.4.68 について説明しています。

| ノード | 役割 | 設定 |
|---|---|---|
| Account（設定ノード） | サービスにサインインします | Username、Password、MQTT Hostname と Web API Hostname（そのままにします）、Context Store（メモリーベースのストア） |
| alexa-smart-home-v3 | デバイスへの各コマンドをフローに送ります | Account、Device、Auto Acknowledge |
| alexa-smart-home-v3-state | デバイスの状態を報告します | Account、Device |
| alexa-smart-home-v3-resp | Auto Acknowledge がオフのときにコマンドに応答します | なし |

- アカウントは一度追加すれば、すべてのフローで使えます。
- デバイスごとに、コマンドノードと状態ノードを 1 つずつ使います。
- このサイトでデバイスを追加したら、**Device** の一覧の横にある更新ボタンを使うと表示されます。
- 各ノードの下には **connected** または **disconnected** と表示されます。
