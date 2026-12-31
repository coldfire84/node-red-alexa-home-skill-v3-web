---
title: Node-RED のノードをインストールする
summary: Node-RED にノードを追加し、アカウントでサインインします。
order: 4
step: 3
source: 2
contexts: linking
---

## インストール {#install}

1. Node-RED でメインメニュー（右上の三本線）を開き、**Manage palette** を選びます。
2. **Install** タブを開き、`node-red-contrib-alexa-smart-home` を検索します。
3. **Install** を選びます。パレットの **alexa** グループにノードが表示されます。

![Node-RED のパレットでノードを検索してインストールしているところ](/static/help/install-nodes.webp)

## サインイン {#sign-in}

1. **alexa-smart-home-v3** ノードをワークスペースにドラッグし、ダブルクリックします。
2. **Account** の横にある鉛筆ボタンを選び、アカウントを追加します。
3. このサイトのユーザー名 [[username]] とパスワードを入力し、**Add** を選びます。
4. **Device** の一覧からデバイスを選びます。追加したばかりの場合は、一覧の横にある更新ボタンを使ってください。
5. **Done** を選び、続けて **Deploy** を選びます。

![ノードのアカウント設定。ユーザー名とパスワードの入力欄があります](/static/help/account-config.webp)

```tip
**MQTT Hostname** と **Web API Hostname** はそのままにしておきます。アカウントは一度追加すれば、すべてのフローで使えます。
```

## うまくいったか確認する {#check}

ノードの下に緑の点と **connected** が表示されます。**disconnected** と表示される場合は、[ノードに disconnected と表示される](/help/troubleshoot/node-disconnected) を参照してください。

## 更新する {#update}

1. Node-RED でメインメニューを開き、**Manage palette** を選びます。
2. **Nodes** タブで `node-red-contrib-alexa-smart-home` を探し、新しいバージョン番号の **update to** を選びます。
3. 再起動を求められたら Node-RED を再起動します。再起動後に新しいバージョンが動きます。

Node-RED が再接続すると、**マイデバイス** の **アドイン** に新しいバージョンが表示されます。
