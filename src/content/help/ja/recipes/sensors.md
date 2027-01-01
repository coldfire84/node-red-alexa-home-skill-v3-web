---
title: "センサー：温度、湿度、人感、開閉"
summary: センサーの値を Alexa と Google に送り、尋ねたり Alexa の定型アクションを始めたりします。
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**デバイスの種類：** 温度・湿度センサー、人感センサー、開閉センサー。それぞれ同じ名前のインターフェースを使います。湿度も測る温度センサーには、**湿度** インターフェースを追加します。それぞれ **状態を報告** をオンにします。
センサーはコマンドを受け取りません。フローがセンサーの値を状態ノードに送ります。

## 話しかける例 {#say}

```say
「Alexa、リビングの温度は？」
「Alexa、勝手口は開いてる？」
```

Amazon は湿度の音声リクエストを掲載していません。Alexa は値を受け取り、Alexa アプリはそれをデバイスと一緒に表示します。

人感センサーや開閉センサーで、Alexa の定型アクションを始めることもできます。Alexa アプリで定型アクションを作成し、実行条件を設定するときに **スマートホーム** からセンサーを選びます。

## Google Home で {#google}

Google は、温度、湿度、人感、開閉の各センサーを、その値と一緒に Google Home アプリに表示します。人感センサーは、在室か不在かで表示されます。

```say
「OK Google、リビングの温度は？」
```

新しいセンサーは、フローが値を送るまで値を表示しません。それまで Google は、準備ができていないと表示します。

## フロー {#flow}

センサーごとに 1 段、全部で 3 段です。各段は Tasmota のトピックを購読し、値をそのセンサーの状態ノードに送ります。状態ノードごとに別のデバイスを選んでください。1 段目は、センサーが湿度を読み取る場合は湿度も送ります。

```flow sensors
```

## 送る内容 {#state}

| センサー | 送る状態 |
|---|---|
| 温度 | `{ "temperature": 21.5 }`（デバイスの単位で） |
| 湿度 | `{ "humidity": 48 }`、0〜100 の相対湿度（Node-RED のノード 0.6.0 が必要） |
| 人感 | `{ "motion": "DETECTED" }` または `"NOT_DETECTED"` |
| 開閉 | `{ "contact": "DETECTED" }`（開）または `"NOT_DETECTED"`（閉） |

Amazon は、人感センサーの `DETECTED` と `NOT_DETECTED` の間を 30 秒以上空けるよう求めています（[Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html) を参照）。多くのセンサーは自分でそれだけ待ちます。もっと早く解除されるセンサーでは、たとえば trigger ノードを使って、フローで `NOT_DETECTED` を遅らせてください。

ほとんどのオートメーションでは、Alexa の定型アクションより Node-RED 自体のほうが速く確実です。Alexa に話させたいときや、Alexa だけが知っているデバイスを操作したいときに Alexa を使ってください。
