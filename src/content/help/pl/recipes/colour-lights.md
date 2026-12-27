---
title: "Kolorowe światła: kolor i odcienie bieli"
summary: Ustawiaj kolor lub odcień bieli po nazwie, dla żarówek, które to obsługują.
order: 2
source: 1
related: recipes/lights, reference/messages
device: ColorController
---

**Typ urządzenia:** Światło/ żarówka. **Interfejsy:** Zasilanie, Jasność, Kolor, Temperatura barwowa (wybierz te, które ma Twoja żarówka). Dla interfejsu Temperatura barwowa ustaw zakres obsługiwany przez żarówkę, w kelwinach.

## Co możesz powiedzieć {#say}

```say
„Alexa, set [[device]] to green”
„Alexa, set [[device]] to warm white”
„Hey Google, ustaw [[device]] na niebieski”
```

## Przepływ {#flow}

```flow colour-lights
```

## Import {#import}

1. Wybierz **Kopiuj przepływ**, a potem w Node-RED otwórz menu główne i wybierz **Import**. Wklej przepływ i wybierz **Import**.
2. Kliknij dwukrotnie każdy węzeł **alexa-smart-home-v3** (i jego węzeł stanu), wybierz swoje konto i urządzenie, a potem wybierz **Done**.
3. Kliknij dwukrotnie **Send to the bulb** i wybierz swój broker MQTT. Funkcja wysyła do tematu Tasmoty [[topic]], utworzonego z nazwy Twojego urządzenia. Jeśli Twoja żarówka używa innego tematu, zmień go w funkcji.
4. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Co dociera do Twojego przepływu {#messages}

| Mówisz | msg.command | msg.payload |
|---|---|---|
| „set to green” | `SetColor` | `{ "hue": 120, "saturation": 1, "brightness": 1 }` |
| „set to warm white” | `SetColorTemperature` | `2200` (kelwiny) |
| „warmer”, „cooler” (tylko Alexa) | `DecreaseColorTemperature`, `IncreaseColorTemperature` | to samo co msg.command |

Nazwane odcienie Alexy: warm white 2200, soft white 2700, white 4000, daylight 5500, cool white 7000.

```tip
Jako stan wysyłaj kolor albo temperaturę barwową, nie oba w jednej aktualizacji: jedno zastępuje drugie.
```
