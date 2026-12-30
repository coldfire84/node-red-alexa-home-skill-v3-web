---
title: "インターフェースごとのメッセージ"
summary: 各コマンドで msg.command と msg.payload に入る内容。
order: 1
source: 2
related: reference/state-messages, devices/types
---

**alexa-smart-home-v3** ノードからのメッセージには、必ず `msg.command`（コマンド）と `msg.payload`（その値）があります。Alexa と Google の両方が送るコマンドでは、内容は同じです。`msg.name`（デバイスの名前）と `msg.acknowledge` もあります。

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
| 入力 | `SelectInput` | `HDMI1`-`HDMI4`、`phono`、`audio1`、`audio2`、`chromecast` | Alexa |
| チャンネル | `ChangeChannel` | `"101"`、または `"BBC 1"` のような名前 | Alexa |
| 再生 | `Play`、`Pause`、`Stop`、`FastForward`、`Rewind`、`Next`、`Previous`、`StartOver` | msg.command と同じ | Alexa |
| スピーカー | `SetVolume` | 0〜100 | 両方 |
| スピーカー、スピーカー（ベーシック） | `AdjustVolume` | 変化量。スピーカー（ベーシック）では段階数 | Alexa |
| スピーカー | `SetMute` | `"ON"`、`"OFF"` | Alexa |

Alexa のサーモスタットのコマンドには `msg.temperatureScale`（`CELSIUS` または `FAHRENHEIT`）もあります。Google のサーモスタットのコマンドは常に摂氏です。

「Alexa, set Bedroom Light to 80%」の場合の例：

```json
{
  "name": "Bedroom Light",
  "command": "SetBrightness",
  "payload": 80,
  "acknowledge": true,
  "extraInfo": {}
}
```
