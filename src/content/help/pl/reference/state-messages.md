---
title: "Wiadomości stanu"
summary: Nazwy i wartości stanu, które przyjmuje węzeł stanu, oraz które interfejsy pokazują stan.
order: 2
source: 4
related: state/report-state, troubleshoot/wrong-state
---

Wysyłaj stan do węzła **alexa-smart-home-v3-state** jako `msg.payload.state`, z jedną lub kilkoma z tych nazw:

| Nazwa | Wartość |
|---|---|
| `power` | `"ON"` lub `"OFF"` |
| `brightness` | liczba całkowita od 0 do 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | od 0 do 360, od 0 do 1, od 0 do 1 (wysyłaj wszystkie trzy) |
| `colorTemperature` | kelwiny, liczba całkowita od 1000 do 10000 |
| `percentage`, `percentageDelta` | liczba całkowita od 0 do 100, zmiana od -100 do 100 |
| `rangeValue`, `rangeValueDelta` | liczba |
| `temperature` | liczba, w skali urządzenia |
| `humidity` | liczba od 0 do 100, wilgotność względna (urządzenia z interfejsem Wilgotność) |
| `thermostatSetPoint`, `targetSetpointDelta` | od -100 do 100, liczba |
| `thermostatMode` | `AUTO`, `COOL`, `ECO`, `EM_HEAT`, `HEAT` lub `OFF`, jeden z trybów urządzenia |
| `lock` | `"LOCKED"` lub `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` lub `"NOT_DETECTED"` |
| `input` | wejście, np. `HDMI1` |
| `volume`, `volumeDelta`, `mute` | liczba całkowita od 0 do 100, zmiana od -100 do 100, `"ON"` lub `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } } }
```

Wiadomość tworzona przez Twój przepływ, bez `msg.command`, nie potrzebuje `msg.acknowledge`: węzeł stanu traktuje ją jako potwierdzoną. Węzeł stanu używa tylko `msg.payload`, a także `msg.command` i `msg.acknowledge`, gdy wiadomość pochodzi z węzła poleceń. Pomija `msg.topic`.

Węzeł stanu sprawdza każdą wartość przed wysłaniem. Wartość niezgodna z tymi zasadami nie jest wysyłana, a węzeł ostrzega, co poprawić, np. `brightness must be a whole number from 0 to 100; got 500`. Nazwa spoza listy też nie jest wysyłana. `thermostatMode` `ON` jest odrzucany: zgłaszaj zamiast tego tryb, w którym jest termostat.

Nazwy kończące się na Delta zmieniają zapisaną wartość, więc usługa musi najpierw mieć jakąś wartość.

`percentage` to interfejs Procent, np. prędkość wentylatora. To nie wilgotność: dla niej wysyłaj `humidity`. Do `humidity` potrzebne są węzły Node-RED w wersji 0.6.0.

## Które interfejsy pokazują stan {#support}

| Interfejs | Aplikacja Alexa | Google Home |
|---|---|---|
| Zasilanie, Jasność, Kolor, Temperatura barwowa, Zamek, Zakres, Termostat, Czujnik otwarcia | Tak | Tak |
| Procent, Czujnik ruchu, Czujnik temperatury | Tak | Nie |
| Czujnik wilgotności | Tak | Tylko termostaty |
| Wejście, Głośnik | Nie | Tak |
| Kanał, Odtwarzanie, Scena, Głośnik (prosty) | Nie | Nie |

Stan interfejsu Zakres dociera do Google tylko dla rolet, wentylatorów i termostatów. Dla termostatu Google pokazuje też temperaturę w pomieszczeniu, jeśli wysyłasz `temperature`, a także wilgotność, jeśli wysyłasz również `humidity`.
