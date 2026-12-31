---
title: "Czujniki: temperatura, ruch i otwarcie"
summary: Wysyłaj odczyty czujników do Alexy, aby o nie pytać lub uruchamiać rutyny Alexy.
order: 6
source: 2
related: state/report-state, reference/state-messages
---

**Typy urządzeń:** Czujnik temperatury, Czujnik ruchu, Czujnik otwarcia, każdy z interfejsem o tej samej nazwie. Dla każdego włącz **Raportuj stan**. Google nie dostaje tych czujników.

Czujniki nie przyjmują poleceń: Twój przepływ wysyła ich odczyty do węzła stanu.

## Co możesz powiedzieć {#say}

```say
„Alexa, what is the temperature in the lounge?”
„Alexa, is Back Door open?”
```

Czujnik ruchu lub otwarcia może też uruchamiać rutynę Alexy: w aplikacji Alexa utwórz rutynę i przy wyborze tego, co ją uruchamia, wybierz czujnik w sekcji **Smart Home**.

## Przepływ {#flow}

Trzy rzędy, po jednym na czujnik. Każdy nasłuchuje na temacie Tasmoty i wysyła odczyt do węzła stanu danego czujnika. W każdym węźle stanu wybierz inne urządzenie.

```flow sensors
```

## Co wysyłać {#state}

| Czujnik | Stan do wysłania |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` w skali urządzenia |
| Ruch | `{ "motion": "DETECTED" }` lub `"NOT_DETECTED"` |
| Otwarcie | `{ "contact": "DETECTED" }` (otwarte) lub `"NOT_DETECTED"` (zamknięte) |

Amazon prosi o co najmniej 30 sekund między `DETECTED` a `NOT_DETECTED` czujnika ruchu (zobacz [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Wiele czujników samo czeka tak długo. Jeśli Twój kasuje wykrycie wcześniej, wstrzymaj `NOT_DETECTED` w przepływie, np. węzłem trigger.

W większości automatyzacji sam Node-RED jest szybszy i bardziej niezawodny niż rutyna Alexy: używaj Alexy, gdy ma coś powiedzieć albo sterować urządzeniami, które zna tylko Alexa.
