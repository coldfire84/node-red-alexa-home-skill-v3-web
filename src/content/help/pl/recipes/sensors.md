---
title: "Czujniki: temperatura, wilgotność, ruch i otwarcie"
summary: Wysyłaj odczyty czujników do Alexy i Google, aby o nie pytać lub uruchamiać rutyny Alexy.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Typy urządzeń:** Czujnik temperatury / wilgotności, Czujnik ruchu, Czujnik otwarcia, każdy z interfejsem o tej samej nazwie. Do czujnika temperatury, który mierzy też wilgotność, dodaj interfejs **Wilgotność**. Dla każdego włącz **Raportuj stan**.

Czujniki nie przyjmują poleceń: Twój przepływ wysyła ich odczyty do węzła stanu.

## Co możesz powiedzieć {#say}

```say
„Alexa, what is the temperature in the lounge?”
„Alexa, is Back Door open?”
```

Amazon nie podaje żadnego polecenia głosowego dla wilgotności: Alexa dostaje odczyt, a aplikacja Alexa pokazuje go przy urządzeniu.

Czujnik ruchu lub otwarcia może też uruchamiać rutynę Alexy: w aplikacji Alexa utwórz rutynę i przy wyborze tego, co ją uruchamia, wybierz czujnik w sekcji **Smart Home**.

## W Google Home {#google}

Google pokazuje czujniki temperatury, wilgotności, ruchu i otwarcia w aplikacji Google Home, razem z ich odczytami. Czujnik ruchu pokazuje stan zajęty lub wolny.

```say
„Hey Google, jaka jest temperatura w salonie?”
```

Nowy czujnik pokazuje odczyt dopiero wtedy, gdy Twój przepływ go wyśle. Do tego czasu Google pokazuje go jako niegotowy.

## Przepływ {#flow}

Trzy rzędy, po jednym na czujnik. Każdy nasłuchuje na temacie Tasmoty i wysyła odczyt do węzła stanu danego czujnika. W każdym węźle stanu wybierz inne urządzenie. Pierwszy rząd wysyła też wilgotność, gdy czujnik ją mierzy.

```flow sensors
```

## Co wysyłać {#state}

| Czujnik | Stan do wysłania |
|---|---|
| Temperatura | `{ "temperature": 21.5 }` w skali urządzenia |
| Wilgotność | `{ "humidity": 48 }`, wilgotność względna od 0 do 100 (wymaga węzłów Node-RED 0.6.0) |
| Ruch | `{ "motion": "DETECTED" }` lub `"NOT_DETECTED"` |
| Otwarcie | `{ "contact": "DETECTED" }` (otwarte) lub `"NOT_DETECTED"` (zamknięte) |

Amazon prosi o co najmniej 30 sekund między `DETECTED` a `NOT_DETECTED` czujnika ruchu (zobacz [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Wiele czujników samo czeka tak długo. Jeśli Twój kasuje wykrycie wcześniej, wstrzymaj `NOT_DETECTED` w przepływie, np. węzłem trigger.

W większości automatyzacji sam Node-RED jest szybszy i bardziej niezawodny niż rutyna Alexy: używaj Alexy, gdy ma coś powiedzieć albo sterować urządzeniami, które zna tylko Alexa.
