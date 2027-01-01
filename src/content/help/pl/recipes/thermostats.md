---
title: "Termostaty: temperatura i tryb"
summary: Ustawiaj temperaturę docelową i tryb oraz pokazuj temperaturę w pomieszczeniu.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Typ urządzenia:** Termostat/ HVAC. **Interfejs:** Termostat. W nowym urządzeniu Czujnik temperatury jest zaznaczany razem z nim, aby raportować temperaturę w pomieszczeniu; odznacz go, jeśli Twój termostat nie ma czujnika. Dodaj Wilgotność, aby raportować także wilgotność; Google pokazuje obie. Wybierz tryby, które ma Twoje ogrzewanie; Grzanie lub Chłodzenie jest wymagane. Włącz **Raportuj stan**. Termostat ma jedną temperaturę docelową: termostaty z osobnymi temperaturami docelowymi dla grzania i chłodzenia nie są obsługiwane.

Google pokazuje wilgotność tylko wtedy, gdy termostat raportuje swój tryb, temperaturę docelową i temperaturę w pomieszczeniu.

```warning
Termostat w stopniach Fahrenheita używany z Google wymaga węzłów Node-RED w wersji 0.6.0, które oznaczają polecenia Google skalą urządzenia.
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

Temperatury przychodzą w skali urządzenia, od Alexy i od Google, a `msg.temperatureScale` ma wartość `CELSIUS` lub `FAHRENHEIT`. Żądanie w drugiej skali usługa przelicza, z dokładnością do pół stopnia Celsjusza lub pełnego stopnia Fahrenheita. Temperatura spoza zakresu ustawionego dla urządzenia jest odrzucana, zanim dotrze do Twojego przepływu. Zmiana też jest sprawdzana, gdy usługa zna już temperaturę docelową, więc zgłaszaj ją ze swojego przepływu.

## Tryb Wł. {#on}

Wł. to tryb Google. Gdy Google włącza termostat, Twój przepływ dostaje `SetThermostatMode` z `ON`. Google ma na myśli „wróć do trybu sprzed wyłączenia”. Węzeł stanu nie przyjmuje `ON` jako `thermostatMode`, więc go nie zgłaszaj. Przełącz ogrzewanie z powrotem na ostatni tryb i zgłoś ten tryb, np. `HEAT`. Przepływ powyżej tak robi.
