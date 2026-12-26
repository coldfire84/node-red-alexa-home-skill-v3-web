---
title: Home Assistant
summary: Home Assistant ですでに操作しているデバイスを、Node-RED とその Home Assistant ノードを通じて Alexa と Google Home で使います。
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

デバイスがすでに [Home Assistant](https://www.home-assistant.io/) で動いているなら、Node-RED で音声コマンドをそのデバイスに渡せます。間に入るのは Node-RED です。このサービスのノードがコマンドを受け取り、Home Assistant ノードがそれを実行します。Home Assistant 自体がこのサービスに接続することはありません。

```note
各デバイスは、これまでどおりこのサイトの **マイデバイス** で、呼びかけるときの名前を付けて追加します。フローは、そのデバイスを Home Assistant のエンティティ（例：`light.lounge_lamp`）に結び付けます。
```

## 必要なもの {#need}

- Home Assistant ノードが入った Node-RED。いちばん簡単なのは Home Assistant の Node-RED アドオンで、Home Assistant への接続があらかじめ設定されています。Node-RED を別の場所で動かしている場合は、パレットから `node-red-contrib-home-assistant-websocket` をインストールし、そのサーバー設定に Home Assistant のアドレスと長期アクセストークンを追加します。
- 同じ Node-RED に、このサービスのノード：[Node-RED のノードをインストールする](/help/start/install-nodes) を参照してください。
- 操作したいエンティティごとに、このサイトのデバイス。このガイドでは、電源と明るさを持つ照明/電球を使います。

## フローのしくみ {#shape}

```diagram
voice | あなたが話す | 「OK Google、[[device|リビングのランプ]]を40%にして」
workflow | デバイスのノード | msg.command SetBrightness と msg.payload 40 を送ります
gear | function | Home Assistant のアクションとそのデータを選びます
house | Action ノード | Home Assistant のエンティティに light.turn_on を呼び出します
light-bulb | Events: state ノード | エンティティの変化を検知し、状態を報告します
```

フローは 2 段です。上の段はコマンドを Home Assistant に運びます。下の段はエンティティを見張るので、Home Assistant やスイッチで行った変更も Alexa と Google のアプリに表示されます。

## ノード {#nodes}

- **alexa-smart-home-v3**：デバイスへのコマンドを受け取ります。
- **function**（Command to Home Assistant）：各コマンドを、`action` と `data` を持つ `msg.payload` に変えます。
- **Action**（Home Assistant ノード）：**Entity** に照明（例：`light.lounge_lamp`）を設定し、**Action** は空のままにします。function が指定します。
- **Events: state**（Home Assistant ノード）：**Entity** に同じ照明を設定します。
- **function**（State from Home Assistant）：エンティティの状態を `power` と `brightness` に変えます。
- **alexa-smart-home-v3-state**：その状態を Alexa と Google に送ります。

1 つ目の function：

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

2 つ目の function です。**Events: state** ノードは、状態（`on` または `off`）を `msg.payload` に、エンティティ全体を `msg.data.new_state` に入れます。Home Assistant は明るさを 0〜255 で返します。

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## 作る {#build}

1. **alexa-smart-home-v3** ノード、**function** ノード、パレットの Home Assistant セクションにある **Action** ノードを配置し、一列につなぎます。
2. その下に **Events: state** ノード、**function** ノード、**alexa-smart-home-v3-state** ノードを配置し、一列につなぎます。
3. 上の 2 つの function を、それぞれの function ノードに貼り付けます。
4. このサービスの各ノードをダブルクリックし、アカウントとデバイスを選んで **Done** を選びます。両方の Home Assistant ノードで、サーバーと照明を選びます。
5. **Deploy** を選びます。デバイスのノードの下に **connected** と表示されます。

## 試してみる {#example}

「OK Google、[[device|リビングのランプ]]を40%にして」と話しかけます。

1. デバイスのノードが、`msg.command` `SetBrightness` と `msg.payload` `40` を送ります。
2. function が次の内容を **Action** ノードに渡します：

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant が照明を 40% で点け、状態は `on`、明るさは 102 になります。
4. **Events: state** ノードが変化を検知し、2 つ目の function が `{ "power": "ON", "brightness": 40 }` を状態ノードに送ります。Alexa と Google のアプリに、照明が 40% で点いていると表示されます。

```check
Home Assistant で照明を消してみます。数秒以内に、Alexa と Google のアプリでオフと表示されます。表示されない場合は、両方の Home Assistant ノードが同じエンティティを使っていること、このサイトでデバイスの **状態を報告** がオンになっていることを確認してください。
```

## そのほかのエンティティ {#other}

スイッチとプラグは `switch.turn_on` と `switch.turn_off`、カバー（ブラインド）は `cover.set_cover_position` と `position`、空調エンティティは `climate.set_temperature` と `temperature` を使います。Home Assistant では、すべてのアクションとそのデータを **Developer tools** の **Actions** で確認できます。状態ノードが受け付ける名前は [状態メッセージ](/help/reference/state-messages) を参照してください。
