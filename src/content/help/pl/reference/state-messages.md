---
title: "Wiadomości stanu"
summary: Nazwy i wartości stanu, które przyjmuje węzeł stanu, oraz które interfejsy pokazują stan.
order: 2
source: 1
related: state/report-state, troubleshoot/wrong-state
---

Wysyłaj stan do węzła **alexa-smart-home-v3-state** jako `msg.payload.state`, z jedną lub kilkoma z tych nazw:

| Nazwa | Wartość |
|---|---|
| `power` | `"ON"` lub `"OFF"` |
| `brightness` | od 0 do 100 |
| `colorHue`, `colorSaturation`, `colorBrightness` | od 0 do 360, od 0 do 1, od 0 do 1 (wysyłaj wszystkie trzy) |
| `colorTemperature` | kelwiny |
| `percentage`, `percentageDelta` | od 0 do 100, od -100 do 100 |
| `rangeValue`, `rangeValueDelta` | liczba |
| `temperature` | liczba, w skali urządzenia |
| `thermostatSetPoint`, `targetSetpointDelta` | liczba |
| `thermostatMode` | jeden z trybów urządzenia, wielkimi literami: `HEAT` |
| `lock` | `"LOCKED"` lub `"UNLOCKED"` |
| `motion`, `contact` | `"DETECTED"` lub `"NOT_DETECTED"` |
| `input` | wejście, np. `HDMI1` |
| `volume`, `volumeDelta`, `mute` | liczba, zmiana, `"ON"` lub `"OFF"` |

```json
{ "payload": { "state": { "power": "ON", "brightness": 80 } }, "acknowledge": true }
```

Nazwy kończące się na Delta zmieniają zapisaną wartość, więc usługa musi najpierw mieć jakąś wartość.

## Które interfejsy pokazują stan {#support}

| Interfejs | Aplikacja Alexa | Google Home |
|---|---|---|
| Zasilanie, Jasność, Kolor, Temperatura barwowa, Zamek, Zakres, Termostat | Tak | Tak |
| Procent, Czujnik otwarcia, Czujnik ruchu, Czujnik temperatury | Tak | Nie |
| Wejście, Głośnik | Nie | Tak |
| Kanał, Odtwarzanie, Scena, Głośnik (prosty) | Nie | Nie |

Stan interfejsu Zakres dociera do Google tylko dla rolet, wentylatorów i termostatów. Dla termostatu Google pokazuje też temperaturę w pomieszczeniu, jeśli wysyłasz `temperature`.
