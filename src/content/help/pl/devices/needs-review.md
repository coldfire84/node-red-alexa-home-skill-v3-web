---
title: "„Do sprawdzenia”: co to znaczy i jak to naprawić"
summary: Urządzenia zapisane przed wprowadzeniem obecnych kontroli mogą wymagać zmiany. Ta strona wymienia każdy problem i sposób jego naprawy.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Etykieta **Do sprawdzenia** obok urządzenia w **Moje urządzenia** oznacza, że urządzenie zostało zapisane, zanim strona zaczęła sprawdzać urządzenia tak jak teraz. Większość takich urządzeń nadal działa. Niektóre problemy sprawiają jednak, że urządzenie nie trafia do Alexy, dopóki ich nie naprawisz.

Wybierz etykietę, aby otworzyć formularz urządzenia na liście problemów. Możesz zapisać inne zmiany, a problemy naprawić, kiedy zechcesz.

## Nazwa {#friendlyName}

**Skutek:** nazwa ze znakami interpunkcyjnymi innymi niż apostrofy (na przykład *Światło #2*) może w ogóle nie dotrzeć do Alexy, więc urządzenia brakuje w aplikacji Alexa.

**Naprawa:** zmień nazwę, używając tylko liter, cyfr, spacji i apostrofów. Potem używaj nowej nazwy z Alexą i zaktualizuj rutyny. Zobacz [nazywanie urządzeń](/help/devices/naming).

## Opis {#description}

**Skutek:** Alexa wymaga opisu o długości od 1 do 128 znaków. Dopóki tego nie naprawisz, Alexa dostaje skrócony opis albo „Device controlled by Node-RED”, gdy opisu brak.

**Naprawa:** wpisz krótki opis, np. *Lampa przy kanapie*.

## Typ urządzenia {#displayCategories}

**Skutek:** dopóki tego nie naprawisz, Alexa dostaje informację, że urządzenie ma typ **Zaawansowane/ inne**, którego Google nie obsługuje.

**Naprawa:** wybierz z listy najbliższy typ.

## Interfejsy {#capabilities}

**Skutek:** interfejs, którego strona nie zna, nic nie robi; urządzenie potrzebuje co najmniej jednego znanego interfejsu.

**Naprawa:** wybierz z listy co najmniej jeden interfejs.

## Tryby termostatu {#thermostatModes}

**Skutek:** dopóki termostat nie ma trybu Grzanie lub Chłodzenie, Alexa dostaje informację, że ma Grzanie.

**Naprawa:** zaznacz Grzanie, Chłodzenie albo oba.

## Skala temperatury {#temperatureScale}

**Skutek:** dopóki skala nie jest ustawiona, Alexa i Google dostają stopnie Celsjusza.

**Naprawa:** wybierz stopnie Celsjusza lub Fahrenheita.

## Zakres temperatury {#temperatureRange}

**Skutek:** Alexa i Google używają tego zakresu, aby odrzucać ustawienia spoza niego, więc minimum większe od maksimum blokuje działanie.

**Naprawa:** wpisz minimum mniejsze od maksimum albo zostaw oba pola puste.

## Zakres temperatury barwowej {#colorTemperatureRange}

**Skutek:** zakres mówi Alexie i Google, jakie odcienie bieli może dawać światło. Odcienie Alexy obejmują od 2200 (ciepła biel) do 7000 (zimna biel).

**Naprawa:** wpisz liczby całkowite od 1000 do 10000, minimum mniejsze od maksimum.

## Sprawdź, czy działa {#check}

Po zapisaniu etykieta znika, a urządzenie w ciągu kilku sekund zostaje ponownie wysłane do Alexy i Google.
