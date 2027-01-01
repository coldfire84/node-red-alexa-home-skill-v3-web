---
title: "デバイスの種類と各アシスタントの対応"
summary: 適切な種類とインターフェースを選び、Alexa と Google がそれをどう扱うかを確認します。
order: 1
source: 7
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

各デバイスには、**デバイスの種類**（それが何か）と 1 つ以上の **インターフェース**（何ができるか）があります。種類によって、アイコンとアシスタントが理解する言葉が決まります。インターフェースによって、どのコマンドがフローに届くかが決まります。

Alexa にはすべてのインターフェースが送られます。Google には、対応する Google の機能があるインターフェースだけが、Google が対応しているデバイスの種類に限って送られます。Alexa 用と Google 用に別々のデバイスを作る必要はありません。

## デバイスの種類 {#types}

| デバイスの種類 | Alexa | Google | 向いているもの |
|---|---|---|---|
| 照明/電球 | はい | はい | ランプ、電球、LED テープ |
| スマートプラグ/コンセント | はい | はい | コンセントにつなぐもの全般：扇風機、ヒーター、電気ケトル |
| スマートスイッチ | はい | はい | 壁スイッチとリレー |
| 扇風機 | はい | はい | 風量を切り替えられる扇風機 |
| 室内ブラインド、屋外ブラインド | はい | はい | ブラインド、カーテン、オーニング |
| サーモスタット/空調 | はい | はい | 暖房、エアコン |
| スマートロック | はい | はい | ドアの鍵 |
| アクティビティ/シーン | はい | はい | 複数のデバイスをまとめて操作（「映画の時間」） |
| マルチメディア機器 | はい | はい | テレビ、メディアプレーヤー、AV レシーバー |
| スピーカー | はい | はい | アンプとスピーカー |
| 開閉センサー | はい | はい | ドアと窓 |
| 人感センサー | はい | はい | 動きの検知 |
| 温度・湿度センサー | はい | はい | 室温や外気温と湿度 |
| 高度な設定/その他 | はい | いいえ | そのほか何でも（Alexa のみ） |

## インターフェース {#interfaces}

| インターフェース | 話しかける例 | Alexa | Google |
|---|---|---|---|
| 電源 | 「キッチンの照明をつけて」 | はい | はい |
| 明るさ | 「リビングの照明を 50% にして」「リビングの照明を暗くして」 | はい | レベルの設定 |
| 色 | 「リビングの照明を緑にして」 | はい | はい |
| 色温度 | 「リビングの照明を電球色にして」「もっと白くして」 | はい | 色合いの設定 |
| パーセント | 「寝室の扇風機を 50% にして」 | はい | いいえ |
| 範囲 | 「キッチンのブラインドを開けて」「扇風機の風量を 3 にして」 | はい | ブラインド、扇風機、サーモスタット |
| サーモスタット | 「サーモスタットを 21 度にして」 | はい | はい |
| ロック | 「玄関のドアを施錠して」 | はい | はい、PIN は任意 |
| シーン | 「映画の時間をつけて」 | オン、設定するとオフも | オン、設定するとオフも |
| 入力 | 「AV レシーバーの入力を HDMI 1 にして」 | はい | はい |
| チャンネル | 「リビングのテレビのチャンネルを 101 にして」 | はい | 番号で |
| 再生 | 「キッチンのテレビを一時停止して」 | はい | 一時停止、再開、停止、次へ、前へ |
| スピーカー | 「AV レシーバーの音量を 50 にして」 | はい | 音量とミュート |
| スピーカー（ベーシック） | 「AV レシーバーの音量を上げて」 | はい | 音量の上げ下げ、ミュート |
| 開閉センサー | 「キッチンの窓は開いてる？」 | はい | はい |
| 人感センサー | Alexa の定型アクションを開始 | はい | Google Home アプリに表示 |
| 温度センサー | 「リビングの温度は？」 | はい | はい |
| 湿度センサー | デバイスと一緒に表示されます。Alexa はこれを尋ねる音声リクエストを掲載していません | はい | はい |

Node-RED のノードのバージョン 0.5.0 は、この表のすべてのコマンドを、どちらのアシスタントから送られてもフローに渡します。何が届くかは [インターフェースごとのメッセージ](/help/reference/messages) を参照してください。入力の名前は [テレビと AV レシーバー](/help/recipes/locks-scenes-media#inputs) にあります。

## 知っておきたいこと {#notes}

- **サーモスタット** の目標温度は 1 つです。暖房と冷房で別々の目標温度を持つサーモスタットには対応していません。暖房か冷房のモードが必要です（Alexa はどちらかを必須としています）。温度は Alexa からも Google からも、デバイス自身の単位でフローに届きます。Google で使う華氏のサーモスタットには、Node-RED ノードのバージョン 0.6.0 が必要です。
- **範囲** は、ブラインドでは 0（閉）から 100（開）、そのほかのデバイスでは 0 から 10 で、弱（1）、中（5）、強（10）です。
- **Google Homeでカーテンとして表示**（室内ブラインド）は、ブラインドを同じコマンドを受け付けるカーテンとして Google に送ります。Alexa には引き続きブラインドとして送られます。
- **色温度** には、1000〜10000 の整数のケルビンで範囲を指定する必要があります。Alexa の名前付きの色合いは 2200（電球色）から 7000（昼光色）までです。
- **スピーカー（ベーシック）** は音量を指定できません。Alexa と Google は段階的に上げ下げします。
- **オフにできる**（アクティビティ/シーン）をオンにすると、シーンに「オフにして」と言えます。[シーンをオフにする](/help/recipes/locks-scenes-media#scene-off) を参照してください。
- Google での **スピーカー（ベーシック）** と **オフにできる** には、バージョン 0.5.0 の Node-RED のノードが必要です。このバージョンの Bridge があり、それより古い Bridge がないことをサービスがアカウントで確認すると、選べるようになります。
- **センサー** はコマンドを受け取りません。「状態を報告」をオンにして、フローから状態を送ってください。Google は、サービスがデバイスの一覧を Google に送るとセンサーを表示し、フローが値を報告するとその値を表示します。
- サーモスタットの温度範囲は Google にも送られるので、Google はその範囲内の温度だけを提示します。
- **湿度** は温度センサーやサーモスタットに追加できます。サービスに `humidity` を送る、バージョン 0.6.0 の Node-RED のノードが必要です。
- Alexa の機能は国と言語によって異なります。Amazon は [インターフェースの一覧](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) で公開しています。

## Alexa と Google のドキュメントでの名前 {#names}

Amazon と Google は、それぞれのインターフェースに独自の名前を付けています。[Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) と [Google](https://developers.home.google.com/cloud-to-cloud/traits) の開発者向けドキュメントで調べるときは、これらの名前を使ってください。

| インターフェース | Alexa のインターフェース | Google のトレイト |
|---|---|---|
| 電源 | `Alexa.PowerController` | `OnOff` |
| 明るさ | `Alexa.BrightnessController` | `Brightness` |
| 色 | `Alexa.ColorController` | `ColorSetting` |
| 色温度 | `Alexa.ColorTemperatureController` | `ColorSetting` |
| パーセント | `Alexa.PercentageController` | なし |
| 範囲 | `Alexa.RangeController` | `OpenClose`（ブラインド）、`FanSpeed`（扇風機とサーモスタット） |
| サーモスタット | `Alexa.ThermostatController`、目標温度 1 つ | `TemperatureSetting` |
| ロック | `Alexa.LockController` | `LockUnlock` |
| シーン | `Alexa.SceneController` | `Scene` |
| 入力 | `Alexa.InputController` | `InputSelector` |
| チャンネル | `Alexa.ChannelController` | `Channel` |
| 再生 | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| スピーカー | `Alexa.Speaker` | `Volume` |
| スピーカー（ベーシック） | `Alexa.StepSpeaker` | `Volume`（一方向、音量レベルなし） |
| 開閉センサー | `Alexa.ContactSensor` | `OpenClose` |
| 人感センサー | `Alexa.MotionSensor` | `OccupancySensing` |
| 温度センサー | `Alexa.TemperatureSensor` | `TemperatureSetting`（室温） |
| 湿度センサー | `Alexa.HumiditySensor` | `HumiditySetting`（センサー）、`TemperatureSetting`（サーモスタット） |
