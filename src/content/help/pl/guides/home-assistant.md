---
title: Home Assistant
summary: Używaj Alexy i Google Home z urządzeniami, którymi już sterujesz w Home Assistant, za pośrednictwem Node-RED i jego węzłów Home Assistant.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Jeśli Twoje urządzenia działają już w [Home Assistant](https://www.home-assistant.io/), Node-RED może przekazywać im polecenia głosowe. Node-RED jest pośrodku: węzeł tej usługi odbiera polecenie, a węzeł Home Assistant je wykonuje. Sam Home Assistant nie łączy się z tą usługą.

```note
Każde urządzenie nadal dodajesz tutaj w **Moich urządzeniach**, z nazwą, którą będziesz wypowiadać. Przepływ łączy to urządzenie z encją w Home Assistant, na przykład `light.lounge_lamp`.
```

## Czego potrzebujesz {#need}

- Node-RED z węzłami Home Assistant. Najprościej jest użyć dodatku Node-RED w Home Assistant, w którym połączenie z Home Assistant jest już skonfigurowane. Jeśli Node-RED działa gdzie indziej, zainstaluj z palety `node-red-contrib-home-assistant-websocket`, a potem dodaj w ustawieniach serwera adres swojego Home Assistant i długoterminowy token dostępu.
- Węzły tej usługi w tym samym Node-RED: zobacz [Zainstaluj węzły Node-RED](/help/start/install-nodes).
- Urządzenie na tej stronie dla każdej encji, którą chcesz sterować. W tym przewodniku używamy typu Światło/ żarówka z interfejsami Zasilanie i Jasność.

## Jak działa przepływ {#shape}

```diagram
voice | Mówisz | „Hey Google, ustaw [[device|Światło w salonie]] na 40 procent”
workflow | Węzeł Twojego urządzenia | Wysyła msg.command SetBrightness i msg.payload 40
gear | Funkcja | Wybiera akcję Home Assistant i jej dane
house | Węzeł Action | Wywołuje light.turn_on dla encji w Home Assistant
light-bulb | Węzeł Events: state | Widzi zmianę encji i odsyła jej stan
```

Przepływ ma dwa rzędy. Górny rząd przekazuje polecenia do Home Assistant. Dolny rząd obserwuje encję, dzięki czemu aplikacje Alexa i Google pokazują też zmiany wprowadzone w Home Assistant lub przełącznikiem.

## Węzły {#nodes}

- **alexa-smart-home-v3**: odbiera polecenia dla Twojego urządzenia.
- **function** (Polecenie do Home Assistant): zamienia każde polecenie w `msg.payload` z polami `action` i `data`.
- **Action** (węzły Home Assistant): w polu **Entity** ustaw swoje światło, na przykład `light.lounge_lamp`, a pole **Action** zostaw puste: uzupełni je funkcja.
- **Events: state** (węzły Home Assistant): w polu **Entity** ustaw to samo światło.
- **function** (Stan z Home Assistant): zamienia stan encji na `power` i `brightness`.
- **alexa-smart-home-v3-state**: wysyła ten stan do Alexy i Google.

Pierwsza funkcja:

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

Druga funkcja. Węzeł **Events: state** umieszcza stan, `on` lub `off`, w `msg.payload`, a całą encję w `msg.data.new_state`; Home Assistant podaje jasność w zakresie od 0 do 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Zbuduj przepływ {#build}

1. Umieść węzeł **alexa-smart-home-v3**, węzeł **function** i węzeł **Action** z sekcji Home Assistant w palecie, a następnie połącz je w rzędzie.
2. Pod nimi umieść węzeł **Events: state**, węzeł **function** i węzeł **alexa-smart-home-v3-state**, a następnie połącz je w rzędzie.
3. Wklej obie powyższe funkcje do węzłów function.
4. Kliknij dwukrotnie każdy węzeł tej usługi, wybierz swoje konto i urządzenie, a potem wybierz **Done**. W obu węzłach Home Assistant wybierz swój serwer i swoje światło.
5. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Wypróbuj {#example}

Powiedz „Hey Google, ustaw [[device|Światło w salonie]] na 40 procent”.

1. Węzeł urządzenia wysyła `msg.command` `SetBrightness` z `msg.payload` `40`.
2. Funkcja przekazuje to do węzła **Action**:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant włącza światło na 40%, a jego stan zmienia się na `on` z jasnością 102.
4. Węzeł **Events: state** widzi zmianę, a druga funkcja wysyła `{ "power": "ON", "brightness": 40 }` do węzła stanu. Aplikacje Alexa i Google pokazują światło włączone na 40%.

```check
Wyłącz światło w Home Assistant: w ciągu kilku sekund aplikacje Alexa i Google pokażą je jako wyłączone. Jeśli tak się nie stanie, sprawdź, czy oba węzły Home Assistant używają tej samej encji i czy dla tego urządzenia na tej stronie włączone jest **Raportuj stan**.
```

## Inne encje {#other}

Przełączniki i wtyczki używają `switch.turn_on` i `switch.turn_off`; covers (rolety) używają `cover.set_cover_position` z `position`; encje klimatyzacji używają `climate.set_temperature` z `temperature`. Home Assistant wymienia wszystkie akcje i ich dane w **Developer tools**, a potem **Actions**. W [wiadomościach stanu](/help/reference/state-messages) znajdziesz nazwy, które przyjmuje węzeł stanu.
