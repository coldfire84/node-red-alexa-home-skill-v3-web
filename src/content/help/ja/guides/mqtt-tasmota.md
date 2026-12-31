---
title: "MQTT デバイスと Tasmota"
summary: Tasmota ファームウェアのデバイスのために、家で小さな MQTT ブローカーを動かします。
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

このヘルプのレシピの多くは、[Tasmota](https://tasmota.github.io/docs/) ファームウェアで動くデバイスと MQTT でやり取りします。[ESPHome](https://esphome.io/) や自作のファームウェアでも同じです。MQTT には、家のネットワーク上のブローカーが必要です。ブローカーは、デバイスと Node-RED の両方が接続する小さなプログラムです。

```warning
デバイスが接続するのはあなた自身のブローカーで、このサービスには接続しません。このサービスに接続するのは Node-RED のノードだけで、その接続はノードが処理します。アカウントのパスワードをデバイスに設定しないでください。
```

## ブローカー {#broker}

[Mosquitto](https://mosquitto.org/) がよく使われています。常時稼働の小さなコンピューター、Docker、または Home Assistant のアドオンとして動かせます。Mosquitto のインストールガイドに従い、次の点を守ってください。

- ユーザー名とパスワードを必須にする（`allow_anonymous false` を設定する）。
- デバイスごとに別のユーザー名を使い、1 台をほかに影響させずに外せるようにする。
- 家のネットワーク内にとどめ、インターネットからポートを転送しない。

あるデバイスが別のデバイスのトピックを読んだり変更したりできないようにするには、ACL ファイルを追加します（`mosquitto.conf` の `acl_file`。[Mosquitto のドキュメント](https://mosquitto.org/man/mosquitto-conf-5.html) を参照）。Node-RED にはすべてのトピックを、各デバイスには自分のトピックだけを許可します。

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto は、起動時か、再読み込みを指示されたときにこのファイルを読み込みます。

## Tasmota {#tasmota}

各デバイスの Tasmota の Web ページで **Configuration**、続けて **MQTT** を開き、ブローカーのアドレス、そのデバイスのユーザー名とパスワード、`kitchen-plug` のようなトピックを入力します。すると Tasmota は `cmnd/kitchen-plug/...` を購読し、`stat/kitchen-plug/...` と `tele/kitchen-plug/...` に報告します。[Tasmota の MQTT ドキュメント](https://tasmota.github.io/docs/MQTT/) を参照してください。

## Node-RED で {#node-red}

ブローカーは、どれか 1 つの **mqtt in** または **mqtt out** ノードで一度だけ追加します（**Server** の横の鉛筆ボタン）。レシピでは `localhost` の *Local MQTT broker* というブローカーを使っているので、自分のブローカーに変更してください。

## ESPHome と自作のファームウェア {#other-firmware}

ESPHome には [MQTT コンポーネント](https://esphome.io/components/mqtt.html) があります。ブローカーのアドレスとユーザー名を設定すると、各エンティティの状態を発行し、デバイス名の下のトピックでコマンドを購読します。自作のファームウェアでは、デバイスごとにコマンド用のトピックと状態用のトピックを決めます。Node-RED のフローは Tasmota のレシピと同じ形です。function が各コマンドを MQTT メッセージに変え、**mqtt in** ノードがデバイスの状態を戻します。

## Zigbee2MQTT と Home Assistant {#more}

- Zigbee2MQTT 経由の Zigbee デバイス：[Zigbee2MQTT](/help/guides/zigbee2mqtt) を参照してください。
- すでに Home Assistant で操作しているデバイス：[Home Assistant](/help/guides/home-assistant) を参照してください。
