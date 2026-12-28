---
title: "Typy urządzeń i co obsługuje każdy asystent"
summary: Wybierz właściwy typ i interfejsy i zobacz, co robią z nimi Alexa i Google.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Każde urządzenie ma **typ urządzenia** (czym jest) i co najmniej jeden **interfejs** (co potrafi). Typ decyduje o ikonie i słowach, które rozumieją asystenci. Interfejsy decydują, które polecenia docierają do Twojego przepływu.

Alexa dostaje każdy interfejs. Google dostaje interfejsy, które mają odpowiednią funkcję w Google, i tylko dla typów urządzeń obsługiwanych przez Google. Nie potrzebujesz osobnych urządzeń dla Alexy i Google.

## Typy urządzeń {#types}

| Typ urządzenia | Alexa | Google | Do czego |
|---|---|---|---|
| Światło/ żarówka | Tak | Tak | Lampy, żarówki, taśmy LED |
| Inteligentna wtyczka/ gniazdko | Tak | Tak | Wszystko, co podłączasz do gniazdka: wentylatory, grzejniki, czajniki |
| Inteligentny przełącznik | Tak | Tak | Włączniki ścienne i przekaźniki |
| Wentylator | Tak | Tak | Wentylatory z biegami |
| Roleta wewnętrzna, Roleta zewnętrzna | Tak | Tak | Rolety, zasłony, markizy |
| Termostat/ HVAC | Tak | Tak | Ogrzewanie, klimatyzacja |
| Inteligentny zamek | Tak | Tak | Zamki drzwi |
| Aktywność/ scena | Tak | Tak | Kilka urządzeń naraz („movie night”) |
| Urządzenie multimedialne | Tak | Tak | Telewizory, odtwarzacze multimedialne, amplitunery |
| Głośnik | Tak | Tak | Wzmacniacze i głośniki |
| Czujnik otwarcia | Tak | Nie | Drzwi i okna |
| Czujnik ruchu | Tak | Nie | Czujki ruchu |
| Czujnik temperatury | Tak | Nie | Temperatura w pomieszczeniu lub na zewnątrz |
| Zaawansowane/ inne | Tak | Nie | Wszystko inne (tylko Alexa) |

## Interfejsy {#interfaces}

| Interfejs | Co możesz powiedzieć | Alexa | Google |
|---|---|---|---|
| Zasilanie | „Turn on Kitchen Light” | Tak | Tak |
| Jasność | „Set Lounge Light to 50%”, „Dim Lounge Light” | Tak | Ustawienie poziomu |
| Kolor | „Set Lounge Light to green” | Tak | Tak |
| Temperatura barwowa | „Set Lounge Light to warm white”, „Make it cooler” | Tak | Ustawienie odcienia |
| Procent | „Set Bedroom Fan to 50%” | Tak | Nie |
| Zakres | „Open Kitchen Blind”, „Set the fan speed to 3” | Tak | Rolety, wentylatory i termostaty |
| Termostat | „Set Thermostat to 21 degrees” | Tak | Tak |
| Zamek | „Lock Front Door” | Tak | Tak, z opcjonalnym kodem PIN |
| Scena | „Turn on Movie Night” | Tak | Tak |
| Wejście | „Change the input to HDMI 1 on AV Receiver” | Tak | Nie trafia do Node-RED |
| Kanał | „Change channel to 101 on Lounge TV” | Tak | Nie trafia do Node-RED |
| Odtwarzanie | „Pause Kitchen TV” | Tak | Nie |
| Głośnik | „Set the volume on AV Receiver to 50” | Tak | Tylko głośność |
| Głośnik (prosty) | „Turn up the volume on AV Receiver” | Tak | Nie |
| Czujnik otwarcia | „Is Kitchen Window open?” | Tak | Nie |
| Czujnik ruchu | Uruchamia rutynę Alexy | Tak | Nie |
| Czujnik temperatury | „What is the temperature in the Lounge?” | Tak | Nie |

„Nie trafia do Node-RED”: usługa odbiera te polecenia Google, ale obecne węzły Node-RED (wersja 0.4.68) nie przekazują ich do Twojego przepływu i zamiast tego pokazują ostrzeżenie „Google Assistant command unsupported!”. Do tych poleceń używaj Alexy.

## Warto wiedzieć {#notes}

- **Termostaty** wymagają trybu Grzanie lub Chłodzenie (Alexa wymaga jednego z nich). Google zawsze używa stopni Celsjusza, niezależnie od ustawionej skali, więc dla termostatu sterowanego przez Google używaj stopni Celsjusza.
- **Zakres** wynosi od 0 (zamknięte) do 100 (otwarte) dla rolet i od 0 do 10 dla innych urządzeń, z poziomami niski (1), średni (5) i wysoki (10).
- **Temperatura barwowa** wymaga zakresu w pełnych kelwinach, od 1000 do 10000. Nazwane odcienie Alexy obejmują od 2200 (ciepła biel) do 7000 (zimna biel).
- **Czujniki** nie przyjmują poleceń. Włącz Raportuj stan i wysyłaj ich stan ze swojego przepływu.
- Funkcje Alexy różnią się w zależności od kraju i języka. Amazon wymienia je na [liście interfejsów](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
