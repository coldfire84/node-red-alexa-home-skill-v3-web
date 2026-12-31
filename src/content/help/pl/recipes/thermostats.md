---
title: "Termostaty: temperatura i tryb"
summary: Ustawiaj temperaturę docelową i tryb oraz pokazuj temperaturę w pomieszczeniu.
order: 4
source: 2
related: devices/types, state/report-state, reference/state-messages
---

**Typ urządzenia:** Termostat/ HVAC. **Interfejs:** Termostat (dodaj Czujnik temperatury, aby raportować temperaturę w pomieszczeniu). Wybierz tryby, które ma Twoje ogrzewanie; Grzanie lub Chłodzenie jest wymagane. Włącz **Raportuj stan**. Termostat ma jedną temperaturę docelową: termostaty z osobnymi temperaturami docelowymi dla grzania i chłodzenia nie są obsługiwane.

```warning
Google zawsze używa stopni Celsjusza, niezależnie od skali ustawionej dla urządzenia. Dla termostatu sterowanego przez Google używaj stopni Celsjusza.
```

## Co możesz powiedzieć {#say}

```say
„Alexa, set [[device|Termostat w przedpokoju]] to 21 degrees”
„Alexa, raise the temperature on [[device|Termostat w przedpokoju]]”
„Hey Google, ustaw [[device|Termostat w przedpokoju]] na grzanie”
```

## Przepływ {#flow}

Funkcja zapamiętuje temperaturę docelową i tryb, raportuje je jako stan i przekazuje do węzła debug: zastąp go węzłami dla Twojego ogrzewania. Dolny rząd raportuje temperaturę w pomieszczeniu z czujnika z Tasmotą.

```flow thermostats
```

## Import {#import}

1. Wybierz **Kopiuj przepływ**, a potem w Node-RED otwórz menu główne i wybierz **Import**. Wklej przepływ i wybierz **Import**.
2. Kliknij dwukrotnie każdy węzeł **alexa-smart-home-v3** (i jego węzeł stanu), wybierz swoje konto i urządzenie, a potem wybierz **Done**.
3. Wybierz swój broker MQTT w **tele/hall-sensor/SENSOR** i zmień temat na temat swojego czujnika.
4. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Co dociera do Twojego przepływu {#messages}

| Mówisz | msg.command | msg.payload |
|---|---|---|
| „set to 21 degrees” | `SetTargetTemperature` | `21` |
| „raise the temperature” (tylko Alexa) | `AdjustTargetTemperature` | `1` lub `-1` |
| „set to heat” | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` lub `ON` (tylko Google) |

Polecenia temperatury zawierają też `msg.temperatureScale`: `CELSIUS` lub `FAHRENHEIT` od Alexy, zawsze `CELSIUS` od Google. Temperatura spoza zakresu ustawionego dla urządzenia jest odrzucana, zanim dotrze do Twojego przepływu; zmiany względne nie są sprawdzane, więc pilnuj limitów swojego ogrzewania w funkcji.

## Tryb Wł. {#on}

Wł. to tryb Google. Gdy Google włącza termostat, Twój przepływ dostaje `SetThermostatMode` z `ON`. Google ma na myśli „wróć do trybu sprzed wyłączenia”. Węzeł stanu nie przyjmuje `ON` jako `thermostatMode`, więc go nie zgłaszaj. Przełącz ogrzewanie z powrotem na ostatni tryb i zgłoś ten tryb, np. `HEAT`. Przepływ powyżej tak robi.
