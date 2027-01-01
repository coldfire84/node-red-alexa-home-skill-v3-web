---
title: "Zamki, sceny i multimedia"
summary: Zamykaj i otwieraj zamki, uruchamiaj sceny i steruj telewizorami oraz amplitunerami.
order: 7
source: 4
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

Polecenie to `Activate` z `msg.payload` `"ON"`. Sceny nie mają stanu: węzeł stanu je pomija.

### Wyłączanie sceny {#scene-off}

Zaznacz **Można wyłączyć** w typie Aktywność/ scena, aby można było poprosić Alexę lub Google o wyłączenie sceny. Twój przepływ dostaje wtedy `Deactivate` z `msg.payload` `"OFF"`. To Twój przepływ decyduje, co znaczy wyłączenie, np. przywrócenie świateł do poprzedniego stanu. Wymaga węzłów Node-RED w wersji 0.5.0.

## Zamki {#locks}

**Typ urządzenia:** Inteligentny zamek. **Interfejs:** Zamek. Polecenia to `Lock` i `Unlock`, z tym samym tekstem w `msg.payload`. Jako stan zgłaszaj `{ "lock": "LOCKED" }` lub `"UNLOCKED"`.

Google wymaga dla zamków kodu PIN: zobacz [pomieszczenia i kody PIN](/help/devices/rooms-and-pin). Zamki nie są dostępne we wszystkich krajach, w których działa Alexa.

## Telewizory i amplitunery {#media}

**Typ urządzenia:** Urządzenie multimedialne lub Głośnik. Wybierz interfejsy, które ma Twoje urządzenie:

| Interfejs | msg.command | msg.payload |
|---|---|---|
| Wejście | `SelectInput` | od `HDMI1` do `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanał | `ChangeChannel`, `SkipChannels` | numer lub nazwa jako tekst: `"101"`, `"BBC 1"`; dla `SkipChannels` o ile kanałów przejść: `1`, `-1` |
| Odtwarzanie | `Play`, `Pause`, `Stop`, `Next` i inne | to samo co msg.command |
| Głośnik | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` lub `-10`, `"ON"` lub `"OFF"` |

Wejście, kanał, głośność i wyciszenie działają z Alexą i Google. Google zmienia kanały według numeru. Odtwarzanie działa tylko z Alexą.

Głośnik (prosty) nie ma `SetVolume`. Alexa i Google podgłaśniają go lub ściszają krokami. Google może go też wyciszyć, z węzłami Node-RED w wersji 0.5.0.

### Wejścia {#inputs}

| Mówisz | msg.payload |
|---|---|
| „HDMI 1” do „HDMI 4” | od `HDMI1` do `HDMI4` |
| „Phono” (w Google także „record player”) | `phono` |
| „Aux 1” (w Google także „audio 1”) | `audio1` |
| „Aux 2” (w Google także „audio 2”) | `audio2` |
| „Media player” (w Google także „Chromecast”) | `chromecast` |

Google dostaje te nazwy tylko po angielsku. Zgłaszaj wejście jako stan z tą samą wartością, np. `{ "input": "HDMI1" }`.
