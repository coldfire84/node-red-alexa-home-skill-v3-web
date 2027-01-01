---
title: "Typy urządzeń i co obsługuje każdy asystent"
summary: Wybierz właściwy typ i interfejsy i zobacz, co robią z nimi Alexa i Google.
order: 1
source: 7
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
| Czujnik otwarcia | Tak | Tak | Drzwi i okna |
| Czujnik ruchu | Tak | Tak | Czujki ruchu |
| Czujnik temperatury / wilgotności | Tak | Tak | Temperatura i wilgotność w pomieszczeniu lub na zewnątrz |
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
| Scena | „Turn on Movie Night” | Włączanie, a po ustawieniu też wyłączanie | Włączanie, a po ustawieniu też wyłączanie |
| Wejście | „Change the input to HDMI 1 on AV Receiver” | Tak | Tak |
| Kanał | „Change channel to 101 on Lounge TV” | Tak | Według numeru |
| Odtwarzanie | „Pause Kitchen TV” | Tak | Pauza, wznowienie, stop, następny, poprzedni |
| Głośnik | „Set the volume on AV Receiver to 50” | Tak | Głośność i wyciszenie |
| Głośnik (prosty) | „Turn up the volume on AV Receiver” | Tak | Głośniej i ciszej, wyciszenie |
| Czujnik otwarcia | „Is Kitchen Window open?” | Tak | Tak |
| Czujnik ruchu | Uruchamia rutynę Alexy | Tak | Wyświetlany w aplikacji Google Home |
| Czujnik temperatury | „What is the temperature in the Lounge?” | Tak | Tak |
| Czujnik wilgotności | Wyświetlany przy urządzeniu; Alexa nie podaje dla niego żadnych poleceń głosowych | Tak | Tak |

Wersja 0.5.0 węzłów Node-RED przekazuje do Twojego przepływu każde polecenie z tej tabeli, niezależnie od tego, który asystent je wysyła. Co dociera, zobaczysz w [wiadomościach dla każdego interfejsu](/help/reference/messages). Nazwy wejść są w sekcji [Telewizory i amplitunery](/help/recipes/locks-scenes-media#inputs).

## Warto wiedzieć {#notes}

- **Termostaty** mają jedną temperaturę docelową. Termostaty z osobnymi temperaturami docelowymi dla grzania i chłodzenia nie są obsługiwane. Wymagają trybu Grzanie lub Chłodzenie (Alexa wymaga jednego z nich). Temperatury docierają do Twojego flow w skali urządzenia, zarówno z Alexy, jak i z Google. Termostat w stopniach Fahrenheita używany z Google wymaga wersji 0.6.0 węzłów Node-RED.
- **Zakres** wynosi od 0 (zamknięte) do 100 (otwarte) dla rolet i od 0 do 10 dla innych urządzeń, z poziomami niski (1), średni (5) i wysoki (10).
- **Pokaż jako zasłonę w Google Home** (typ Roleta wewnętrzna) wysyła roletę do Google jako zasłonę, która przyjmuje te same polecenia. Alexa nadal otrzymuje roletę.
- **Temperatura barwowa** wymaga zakresu w pełnych kelwinach, od 1000 do 10000. Nazwane odcienie Alexy obejmują od 2200 (ciepła biel) do 7000 (zimna biel).
- **Głośnik (prosty)** nie pozwala ustawić głośności. Alexa i Google podgłaśniają go lub ściszają krokami.
- **Można wyłączyć** (dla typu Aktywność/ scena) pozwala poprosić Alexę lub Google o wyłączenie sceny. Zobacz [wyłączanie sceny](/help/recipes/locks-scenes-media#scene-off).
- **Głośnik (prosty)** z Google oraz **Można wyłączyć** wymagają węzłów Node-RED w wersji 0.5.0. Są dostępne, gdy usługa zobaczy na Twoim koncie bridge'a z tą wersją i żadnego starszego.
- **Czujniki** nie przyjmują poleceń. Włącz Raportuj stan i wysyłaj ich stan ze swojego przepływu. Google pokazuje czujnik, gdy usługa wyśle do Google listę Twoich urządzeń, a jego odczyt, gdy Twój przepływ jakiś zgłosi.
- Zakres temperatur termostatu też jest wysyłany do Google, więc Google proponuje tylko temperatury z tego zakresu.
- **Wilgotność** można dodać do czujnika temperatury lub termostatu. Wymaga węzłów Node-RED w wersji 0.6.0, które wysyłają `humidity` do usługi.
- Funkcje Alexy różnią się w zależności od kraju i języka. Amazon wymienia je na [liście interfejsów](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nazwy w dokumentacji Alexy i Google {#names}

Amazon i Google mają własną nazwę dla każdego interfejsu. Używaj tych nazw, aby znaleźć je w dokumentacji dla programistów [Alexy](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) i [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Interfejs | Interfejs Alexy | Trait Google |
|---|---|---|
| Zasilanie | `Alexa.PowerController` | `OnOff` |
| Jasność | `Alexa.BrightnessController` | `Brightness` |
| Kolor | `Alexa.ColorController` | `ColorSetting` |
| Temperatura barwowa | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Procent | `Alexa.PercentageController` | brak |
| Zakres | `Alexa.RangeController` | `OpenClose` (rolety), `FanSpeed` (wentylatory i termostaty) |
| Termostat | `Alexa.ThermostatController`, jedna temperatura docelowa | `TemperatureSetting` |
| Zamek | `Alexa.LockController` | `LockUnlock` |
| Scena | `Alexa.SceneController` | `Scene` |
| Wejście | `Alexa.InputController` | `InputSelector` |
| Kanał | `Alexa.ChannelController` | `Channel` |
| Odtwarzanie | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Głośnik | `Alexa.Speaker` | `Volume` |
| Głośnik (prosty) | `Alexa.StepSpeaker` | `Volume` (jednokierunkowo, bez poziomu głośności) |
| Czujnik otwarcia | `Alexa.ContactSensor` | `OpenClose` |
| Czujnik ruchu | `Alexa.MotionSensor` | `OccupancySensing` |
| Czujnik temperatury | `Alexa.TemperatureSensor` | `TemperatureSetting` (temperatura w pomieszczeniu) |
| Czujnik wilgotności | `Alexa.HumiditySensor` | `HumiditySetting` (czujniki), `TemperatureSetting` (termostaty) |
