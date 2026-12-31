---
title: "鍵、シーン、メディア"
summary: 施錠と解錠、シーンの実行、テレビや AV レシーバーの操作。
order: 7
source: 2
related: devices/rooms-and-pin, devices/types, reference/messages
---

## シーン {#scenes}

**デバイスの種類：** アクティビティ/シーン。**インターフェース：** シーン。ひと言で複数のことをまとめて始めます。

```say
「Alexa、映画の時間をつけて」
「OK Google、映画の時間を有効にして」
```

```flow scenes
```

コマンドは `Activate` で、`msg.payload` は `"ON"` です。シーンには状態がないので、状態ノードはシーンを無視します。

## 鍵 {#locks}

**デバイスの種類：** スマートロック。**インターフェース：** ロック。コマンドは `Lock` と `Unlock` で、`msg.payload` にも同じ文字列が入ります。状態として `{ "lock": "LOCKED" }` または `"UNLOCKED"` を報告します。

Google では鍵に PIN が必要です：[部屋と PIN コード](/help/devices/rooms-and-pin) を参照してください。鍵は、Alexa のすべての国で使えるわけではありません。

## テレビと AV レシーバー {#media}

**デバイスの種類：** マルチメディア機器またはスピーカー。デバイスにあるインターフェースを選びます。

| インターフェース | msg.command | msg.payload |
|---|---|---|
| 入力 | `SelectInput` | `HDMI1`〜`HDMI4`、`phono`、`audio1`、`audio2`、`chromecast` |
| チャンネル | `ChangeChannel`、`SkipChannels` | 番号または名前の文字列：`"101"`、`"BBC 1"`。`SkipChannels` では、移動するチャンネル数：`1`、`-1` |
| 再生 | `Play`、`Pause`、`Stop`、`Next` など | msg.command と同じ |
| スピーカー | `SetVolume`、`AdjustVolume`、`SetMute` | `50`、`10` または `-10`、`"ON"` または `"OFF"` |

入力、チャンネル、音量、ミュートは Alexa と Google で使えます。Google はチャンネルを番号で変更します。再生は Alexa のみで使えます。

スピーカー（ベーシック）には `SetVolume` がありません。Alexa は段階的に上げ下げし、いくつと言わなければ通常は 10 です。

### 入力 {#inputs}

| 話しかける言葉 | msg.payload |
|---|---|
| 「HDMI 1」〜「HDMI 4」 | `HDMI1`〜`HDMI4` |
| 「Phono」（Google では「record player」も） | `phono` |
| 「Aux 1」（Google では「audio 1」も） | `audio1` |
| 「Aux 2」（Google では「audio 2」も） | `audio2` |
| 「Media player」（Google では「Chromecast」も） | `chromecast` |

Google には、これらの名前が英語でのみ送られます。入力は、`{ "input": "HDMI1" }` のように同じ値で状態として報告します。
