---
title: "Światła: włączanie, wyłączanie i jasność"
summary: Włączaj i wyłączaj światło, ustawiaj jego jasność i pokazuj jego stan w aplikacjach Alexa i Google.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Typ urządzenia:** Światło/ żarówka. **Interfejsy:** Zasilanie, Jasność. Działa z Alexą i Google. Włącz dla urządzenia **Raportuj stan**.

## Co możesz powiedzieć {#say}

```say
„Alexa, turn on [[device]]”
„Hey Google, ustaw [[device]] na 40 procent”
„Alexa, dim [[device]]”
```

## Przepływ {#flow}

Funkcja zamienia każde polecenie w wiadomość dla światła z oprogramowaniem Tasmota, wysyłaną przez MQTT. Dla innego rodzaju światła zmień funkcję albo zastąp ją i węzeł MQTT węzłami dla Twojego światła.

```flow lights
```

## Import {#import}

1. Wybierz **Kopiuj przepływ**, a potem w Node-RED otwórz menu główne i wybierz **Import**. Wklej przepływ i wybierz **Import**.
2. Kliknij dwukrotnie każdy węzeł **alexa-smart-home-v3** (i jego węzeł stanu), wybierz swoje konto i urządzenie, a potem wybierz **Done**.
3. Kliknij dwukrotnie **Send to the light** i wybierz swój broker MQTT. Funkcja wysyła do tematu Tasmoty [[topic]], utworzonego z nazwy Twojego urządzenia. Jeśli Twoje światło używa innego tematu, zmień go w funkcji.
4. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Co dociera do Twojego przepływu {#messages}

| Mówisz | msg.command | msg.payload |
|---|---|---|
| „turn on” | `TurnOn` | `"ON"` |
| „turn off” | `TurnOff` | `"OFF"` |
| „set to 40 percent” | `SetBrightness` | `40` |
| „brighter”, „dim” (tylko Alexa) | `AdjustBrightness` | `25` lub `-25` |

Każda wiadomość ma też `msg.name` (nazwę urządzenia) i `msg.acknowledge`. Zobacz [wiadomości dla każdego interfejsu](/help/reference/messages).

## Pokazywanie stanu światła {#state}

Przepływ wysyła każde polecenie także do węzła stanu, więc aplikacje Alexa i Google pokazują, czy światło jest włączone, i ustawioną jasność. Dla „brighter” i „dim” węzeł stanu dodaje zmianę do ostatnio zgłoszonej jasności. Z węzłami Node-RED w wersji 0.6.0 zachowuje tę jasność po deploy, a po starcie Node-RED używa ostatniej jasności znanej usłudze, gdy ma już listę urządzeń. Gdy możesz, zgłaszaj ze swojego przepływu rzeczywistą jasność światła (zobacz [raportowanie stanu](/help/state/report-state)).
