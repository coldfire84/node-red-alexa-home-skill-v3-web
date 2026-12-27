---
title: "Pokazywanie stanu w aplikacjach Alexa i Google"
summary: Pozwól aplikacjom pokazywać, czy światło jest włączone, a czujnikom uruchamiać rutyny Alexy.
order: 1
source: 1
contexts: report-state
related: state/acknowledge, reference/state-messages, troubleshoot/wrong-state
---

Raportowanie stanu pozwala aplikacjom Alexa i Google Home pokazywać stan Twoich urządzeń, np. czy światło jest włączone albo jak ciepło jest w pomieszczeniu, a czujnikom uruchamiać rutyny Alexy. Jest opcjonalne: polecenia głosowe działają bez niego.

## Włącz Raportuj stan {#turn-on}

1. W **Moje urządzenia** wybierz **Edytuj** przy urządzeniu.
2. W sekcji **Raportowanie stanu** włącz **Raportuj stan** i wybierz **Zapisz**.

```warning
Wyłącz Raportuj stan dla każdego urządzenia, dla którego nie wysyłasz stanu. W przeciwnym razie Alexa pyta o stan, który nigdy się nie zmienia, i może pokazywać urządzenie jako nieodpowiadające.
```

## Wysyłanie stanu z przepływu {#send}

Dodaj węzeł **alexa-smart-home-v3-state** dla urządzenia i wysyłaj do niego wiadomości. Są dwa sposoby i większość przepływów używa obu:

1. **Po poleceniu:** podłącz węzeł **alexa-smart-home-v3** bezpośrednio do węzła stanu. Węzeł stanu sam zamienia polecenie na stan, np. `TurnOn` na `power: "ON"`.
2. **Gdy urządzenie zmienia się samo** (własny przycisk, timer, inna aplikacja): wyślij nowy stan z własnego węzła funkcji. To aktualizacja poza pasmem (out-of-band):

```js
return { payload: { state: { power: msg.payload } }, acknowledge: true };
```

[Przepis na wtyczki](/help/recipes/plugs) pokazuje oba sposoby. Używaj jednego węzła stanu na urządzenie, dla tego samego urządzenia co jego węzeł poleceń.

## Czego węzeł stanu nie przekształci {#limits}

- Zmiany względne („brighter”, „warmer”, „raise the temperature”) nie są zamieniane na stan: oblicz nową wartość w przepływie i ją wyślij.
- Sceny, zmiany kanału i odtwarzanie nie mają stanu: nie podłączaj ich do węzła stanu.
- Google wysyła biegi wentylatora jako od `"S1"` do `"S10"`: najpierw zamień je na liczby.
- Nie kopiuj `msg.command` do własnych wiadomości stanu.

## Kiedy aplikacje się aktualizują {#when}

Światła, wtyczki, zamki, termostaty, wentylatory, rolety oraz (tylko w Aleksie) czujniki otwarcia i ruchu są aktualizowane w Aleksie i Google od razu. Inne typy urządzeń pokazują zapisany stan, gdy aplikacja o niego poprosi, np. gdy otworzysz urządzenie. Aktualizacja identyczna z poprzednią jest pomijana, a aktualizacje wysłane w odstępie około sekundy mogą zostać połączone.

Nie każdy interfejs ma stan: zobacz [wiadomości stanu](/help/reference/state-messages).
