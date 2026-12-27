---
title: "Zamki, sceny i multimedia"
summary: Zamykaj i otwieraj zamki, uruchamiaj sceny i steruj telewizorami oraz amplitunerami.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Sceny {#scenes}

**Typ urządzenia:** Aktywność/ scena. **Interfejs:** Scena. Jedno zdanie uruchamia kilka rzeczy naraz.

```say
„Alexa, turn on Movie Night”
„Hey Google, włącz Movie Night”
```

```flow scenes
```

Polecenie to `Activate` z `msg.payload` `"ON"`. Sceny nie mają stanu: nie podłączaj ich do węzła stanu.

## Zamki {#locks}

**Typ urządzenia:** Inteligentny zamek. **Interfejs:** Zamek. Polecenia to `Lock` i `Unlock`, z tym samym tekstem w `msg.payload`. Jako stan zgłaszaj `{ "lock": "LOCKED" }` lub `"UNLOCKED"`.

Google wymaga dla zamków kodu PIN: zobacz [pomieszczenia i kody PIN](/help/devices/rooms-and-pin). Zamki nie są dostępne we wszystkich krajach, w których działa Alexa.

## Telewizory i amplitunery {#media}

**Typ urządzenia:** Urządzenie multimedialne lub Głośnik. Wybierz interfejsy, które ma Twoje urządzenie:

| Interfejs | msg.command | msg.payload |
|---|---|---|
| Wejście | `SelectInput` | od `HDMI1` do `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanał | `ChangeChannel` | numer lub nazwa jako tekst: `"101"`, `"BBC 1"` |
| Odtwarzanie | `Play`, `Pause`, `Stop`, `Next` i inne | to samo co msg.command |
| Głośnik | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` lub `-10`, `"ON"` lub `"OFF"` |

Wejście, kanał, odtwarzanie i wyciszenie działają tylko z Alexą; Google może ustawiać i zmieniać głośność.
