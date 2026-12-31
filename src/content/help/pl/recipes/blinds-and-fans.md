---
title: "Rolety i wentylatory"
summary: Otwieraj, zamykaj i ustawiaj rolety; ustawiaj biegi wentylatorów.
order: 5
source: 2
related: devices/types, reference/messages
---

**Typ urządzenia:** Roleta wewnętrzna lub Roleta zewnętrzna albo Wentylator. **Interfejs:** Zakres (a dla wentylatora także Zasilanie). Działa z Alexą i Google.

Dla rolet 0 oznacza zamkniętą, a 100 otwartą. Dla wentylatorów i innych urządzeń zakres wynosi od 0 do 10: niski to 1, średni 5, a wysoki 10.

## Co możesz powiedzieć {#say}

```say
„Alexa, open [[device|Roleta w salonie]]”
„Alexa, set [[device|Roleta w salonie]] to 50”
„Hey Google, zamknij [[device|Roleta w salonie]]”
```

## Przepływ {#flow}

Ten przepływ jest dla rolety sterowanej przez Tasmotę w trybie shutter. Zapamiętuje pozycję, dzięki czemu działa „raise” i „lower”, i raportuje nową pozycję jako stan.

```flow blinds
```

## Import {#import}

1. Wybierz **Kopiuj przepływ**, a potem w Node-RED otwórz menu główne i wybierz **Import**. Wklej przepływ i wybierz **Import**.
2. Kliknij dwukrotnie każdy węzeł **alexa-smart-home-v3** (i jego węzeł stanu), wybierz swoje konto i urządzenie, a potem wybierz **Done**.
3. Wybierz swój broker MQTT w **Send to the blind**. Funkcja wysyła do tematu Tasmoty [[topic]], utworzonego z nazwy Twojego urządzenia. Jeśli Twoja roleta używa innego tematu, zmień go w funkcji.
4. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Co dociera do Twojego przepływu {#messages}

| Mówisz | msg.command | msg.payload |
|---|---|---|
| „open”, „close”, „set to 50” | `SetRangeValue` | `100`, `0`, `50` |
| „raise”, „lower” (tylko Alexa) | `AdjustRangeValue` | `10` lub `-10` |

## Wentylatory {#fans}

Z Google bieg wentylatora przychodzi jako tekst od `"S1"` do `"S10"`. Gdy podłączysz go bezpośrednio do węzła stanu, jest zgłaszany jako `rangeValue` od 1 do 10. W stanie, który tworzy Twój przepływ, najpierw zamień go na liczbę. Jeśli wentylator ma interfejs Zasilanie, wyłączony wentylator zgłaszaj przez `power`, a nie jako bieg 0.
