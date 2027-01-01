---
title: "部屋と PIN コード（Google）"
summary: Google Home に部屋を提案し、Google がドアを解錠する前に PIN を求めるようにします。
order: 4
source: 2
contexts: device-form
related: devices/types, start/connect-google
---

## 部屋のヒント {#room}

デバイスのフォームの **Googleの部屋のヒント** は、Google Home がデバイスを追加するときに *キッチン* などの部屋を提案します。デバイスは、あとから Google Home アプリで別の部屋に移せます。Alexa はこのヒントを使いません。Alexa アプリでデバイスをグループに入れてください。

## PIN コード {#pin}

**Google Homeの2段階認証** をオンにして PIN を設定すると、Google はそのデバイスでコマンドを実行する前に PIN を尋ねます。Google で操作する鍵には PIN が必要です。

- Google がセキュリティコードを尋ねるので、PIN を答えます。
- Alexa はこの PIN を使いません。鍵の音声コードは Alexa アプリで設定してください。
- PIN はこのサイトに保存され、Google にも Node-RED にも送られません。Google がコマンドを求めたときに、このサイトが PIN を確認します。
- PIN は4〜8桁の数字です。このルールより前に設定した PIN は、変更するまでそのまま使えます。
- 1つの鍵で15分間に5回、またはアカウント全体で1日に20回 PIN を間違えると、Google は PIN が必要なコマンドを一時停止します。再び使える時刻はマイデバイスに表示されます。鍵の PIN を新しくすると、一時停止はすぐに解除されます。
