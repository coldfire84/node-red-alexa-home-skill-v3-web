---
title: "Pokazywanie stanu w aplikacjach Alexa i Google"
summary: Pozwól aplikacjom pokazywać, czy światło jest włączone, a czujnikom uruchamiać rutyny Alexy.
order: 1
source: 2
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
2. **Gdy urządzenie zmienia się samo** (własny przycisk, timer, inna aplikacja): wyślij nowy stan z własnego węzła funkcji. To aktualizacja poza pasmem (out-of-band). Nie ma `msg.command`, więc nie potrzebuje `msg.acknowledge`:

```js
return { payload: { state: { power: msg.payload } } };
```

[Przepis na wtyczki](/help/recipes/plugs) pokazuje oba sposoby. Używaj jednego węzła stanu na urządzenie, dla tego samego urządzenia co jego węzeł poleceń.

## Co węzeł stanu robi z poleceniami {#limits}

- Zmiany względne („brighter”, „warmer”, „raise the temperature”) są dodawane do ostatniego stanu zgłoszonego przez węzeł i utrzymywane w zakresie. Dla „warmer” i „cooler” węzeł zakłada zmianę o 500 kelwinów: jeśli Twój przepływ zmienia światło o inną wartość, zgłoś rzeczywistą wartość.
- Po starcie Node-RED albo gdy deploy uruchomi węzły ponownie, węzeł nie zna jeszcze bieżącej wartości. Do tego czasu nie zgłasza nic dla jasności i temperatury barwowej, a dla procentu, zakresu, głośności i temperatury docelowej wysyła zmianę. Wyślij raz stan urządzenia, aby go ustawić.
- Google wysyła biegi wentylatora jako od `"S1"` do `"S10"`. Węzeł stanu zgłasza je jako `rangeValue` od 1 do 10. W stanie, który tworzy Twój przepływ, używaj liczby.
- Sceny, zmiany kanału i odtwarzanie nie mają stanu. Węzeł stanu je pomija.
- Tryb termostatu `ON` od Google nie jest stanem, który węzeł przyjmuje: zobacz [termostaty](/help/recipes/thermostats#on).
- Nie kopiuj `msg.command` do własnych wiadomości stanu.

## Kiedy aplikacje się aktualizują {#when}

Światła, wtyczki, zamki, termostaty, wentylatory, rolety oraz (tylko w Aleksie) czujniki otwarcia i ruchu są aktualizowane w Aleksie i Google od razu. Inne typy urządzeń pokazują zapisany stan, gdy aplikacja o niego poprosi, np. gdy otworzysz urządzenie.

Pierwsza aktualizacja dla urządzenia jest wysyłana od razu. Aktualizacje z następnego pół sekundy są łączone i wysyłane razem: późniejsza wartość zastępuje wcześniejszą, a zmiany (nazwy kończące się na Delta) są sumowane. Powtórzenie ostatniego stanu wysłanego przez Twój przepływ jest pomijane, z wyjątkiem zmian. Usługa pomija też aktualizację zgodną ze stanem, który już ma.

Nie każdy interfejs ma stan: zobacz [wiadomości stanu](/help/reference/state-messages).
