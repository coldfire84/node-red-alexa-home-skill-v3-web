---
title: "状態メッセージ"
summary: 状態ノードが受け付ける状態の名前と値、状態を表示するインターフェース。
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

状態は `msg.payload.state` として **alexa-smart-home-v3-state** ノードに送り、次の名前を 1 つ以上使います。

| 名前 | 値 |
|---|---|
| `power` | `"ON"` または `"OFF"` |
| `brightness` | 0〜100 の整数 |
| `colorHue`、`colorSaturation`、`colorBrightness` | 0〜360、0〜1、0〜1（3 つともまとめて送ります） |
| `colorTemperature` | ケルビン、1000〜10000 の整数 |
| `percentage`、`percentageDelta` | 0〜100 の整数、-100〜100 の変化量 |
| `rangeValue`、`rangeValueDelta` | 数値 |
| `temperature` | 数値（デバイスの単位で） |
| `humidity` | 0〜100 の数値、相対湿度（湿度インターフェースを持つデバイス） |
| `thermostatSetPoint`、`targetSetpointDelta` | -100〜100 の数値 |
| `thermostatMode` | `AUTO`、`COOL`、`ECO`、`EM_HEAT`、`HEAT`、`OFF` のうち、デバイスのモードのいずれか |
| `lock` | `"LOCKED"` または `"UNLOCKED"` |
| `motion`、`contact` | `"DETECTED"` または `"NOT_DETECTED"` |
| `input` | 入力（例：`HDMI1`） |
| `volume`、`volumeDelta`、`mute` | 0〜100 の整数、-100〜100 の変化量、`"ON"` または `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

フローで作る `msg.command` のないメッセージには、`msg.acknowledge` は必要ありません。状態ノードは応答済みとして扱います。状態ノードが使うのは `msg.payload` だけで、コマンドノードからのメッセージでは `msg.command` と `msg.acknowledge` も使います。`msg.topic` は無視します。

状態ノードは、送る前に各値を確認します。これらのルールに合わない値は送られず、ノードは直すべき点を警告します。たとえば `brightness must be a whole number from 0 to 100; got 500` です。一覧にない名前も送られません。`thermostatMode` の `ON` は受け付けられません。代わりに、サーモスタットの現在のモードを報告してください。

Delta で終わる名前は保存されている値を変えるので、先に値が必要です。

`percentage` は、扇風機の風量などのパーセントインターフェースです。湿度ではありません。湿度には `humidity` を送ってください。`humidity` には、バージョン 0.6.0 の Node-RED のノードが必要です。

## 状態を表示するインターフェース {#support}

| インターフェース | Alexa アプリ | Google Home |
|---|---|---|
| 電源、明るさ、色、色温度、ロック、範囲、サーモスタット、開閉センサー | はい | はい |
| パーセント、人感センサー、温度センサー | はい | いいえ |
| 湿度センサー | はい | サーモスタットのみ |
| 入力、スピーカー | いいえ | はい |
| チャンネル、再生、シーン、スピーカー（ベーシック） | いいえ | いいえ |

範囲の状態が Google に届くのは、ブラインド、扇風機、サーモスタットだけです。サーモスタットでは、`temperature` を送ると Google に室温も表示され、`humidity` も送ると湿度も表示されます。
