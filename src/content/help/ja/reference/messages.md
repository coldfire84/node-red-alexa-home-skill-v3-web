---
title: "インターフェースごとのメッセージ"
summary: 各コマンドで msg.command と msg.payload に入る内容。
order: 1
source: 7
related: reference/state-messages, devices/types
---

**alexa-smart-home-v3** ノードからのメッセージには、必ず `msg.command`（コマンド）と `msg.payload`（その値）があります。Alexa と Google の両方が送るコマンドでは、内容は同じです。`msg.name`（デバイスの名前）、`msg.topic`（ノードの Topic の設定。設定しなければ空）、`msg.acknowledge` もあります。

Alexa のメッセージには `msg.extraInfo` もあり、通常は空です。Google のメッセージには `msg.params` があり、Google 独自のパラメーターが入っています。メッセージをレスポンスノードに送る場合は、`msg._messageId`、`msg._endpointId`、`msg._confId` を残しておいてください。

| インターフェース | msg.command | msg.payload | 送信元 |
|---|---|---|---|
| 電源 | `TurnOn`、`TurnOff` | `"ON"`、`"OFF"` | 両方 |
| 明るさ | `SetBrightness` | 0〜100 | 両方 |
| 明るさ | `AdjustBrightness` | -100〜100 | Alexa |
| 色 | `SetColor` | `{ hue: 0-360, saturation: 0-1, brightness: 0-1 }` | 両方 |
| 色温度 | `SetColorTemperature` | ケルビン（例：2700） | 両方 |
| 色温度 | `IncreaseColorTemperature`、`DecreaseColorTemperature` | msg.command と同じ | Alexa |
| パーセント | `SetPercentage`、`AdjustPercentage` | 0〜100、-100〜100 | Alexa |
| 範囲 | `SetRangeValue` | 0〜100（ブラインド）、0〜10（その他）。Google の扇風機は `"S1"`〜`"S10"` | 両方 |
| 範囲 | `AdjustRangeValue` | 変化量（例：-10） | Alexa |
| サーモスタット | `SetTargetTemperature` | 温度 | 両方 |
| サーモスタット | `AdjustTargetTemperature` | 変化量（例：1 または -1） | Alexa |
| サーモスタット | `SetThermostatMode` | `AUTO`、`COOL`、`HEAT`、`ECO`、`OFF`、`ON`（Google） | 両方 |
| ロック | `Lock`、`Unlock` | msg.command と同じ | 両方 |
| シーン | `Activate` | `"ON"` | 両方 |
| シーン | `Deactivate` | `"OFF"` | 両方 |
| 入力 | `SelectInput` | `HDMI1`-`HDMI4`、`phono`、`audio1`、`audio2`、`chromecast` | 両方 |
| チャンネル | `ChangeChannel` | `"101"`、または `"BBC 1"` のような名前 | 両方 |
| チャンネル | `SkipChannels` | 移動するチャンネル数（例：1 または -1） | 両方 |
| 再生 | `Play`、`Pause`、`Stop`、`FastForward`、`Rewind`、`Next`、`Previous`、`StartOver` | msg.command と同じ | 両方 |
| スピーカー | `SetVolume` | 0〜100 | 両方 |
| スピーカー | `AdjustVolume` | 変化量（例：10 または -10）。Google からは段階数 | 両方 |
| スピーカー（ベーシック） | `AdjustVolume` | 段階数（例：10 または -10） | 両方 |
| スピーカー | `SetMute` | `"ON"`、`"OFF"` | 両方 |
| スピーカー（ベーシック） | `SetMute` | `"ON"`、`"OFF"` | 両方 |

サーモスタットの温度は、どちらからもデバイス自体の単位で届き、コマンドには `msg.temperatureScale`（`CELSIUS` または `FAHRENHEIT`）もあります。もう一方の単位でのリクエストは、先に変換されます。華氏のサーモスタットを Google で使う場合、正しい単位を付けるには、バージョン 0.6.0 の Node-RED のノードが必要です。

- `ON` は Google からのみ届きます。オフにする前のモードに戻すようサーモスタットに求めるものです。状態ノードは `ON` を状態として受け付けません。暖房機器を最後のモードに戻し、`HEAT` のようにそのモードを報告してください。[サーモスタット](/help/recipes/thermostats#on) を参照してください。
- Google からの再生は `Play`、`Pause`、`Stop`、`Next`、`Previous` として届きます。
- Google はチャンネルを番号で変更します。Alexa はチャンネルの名前も渡します。
- `Deactivate` は、**オフにできる** を設定したシーンで届きます。[シーンをオフにする](/help/recipes/locks-scenes-media#scene-off) を参照してください。
- Google の「前のチャンネルに戻る」リクエスト（`returnChannel`）には対応していません。失敗として応答します。
- ノードが対応していないコマンドには、すぐに失敗として応答し、ノードはそのコマンド名を示す警告を表示します。

「Alexa, set Bedroom Light to 80%」の場合の例：

```json
{
  "topic": "",
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
