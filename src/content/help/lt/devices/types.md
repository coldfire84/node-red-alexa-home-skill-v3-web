---
title: Įrenginių tipai ir ką palaiko kiekvienas asistentas
summary: Pasirinkite tinkamą tipą ir sąsajas ir sužinokite, ką su jais daro Alexa ir Google.
order: 1
source: 6
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Kiekvienas įrenginys turi **įrenginio tipą** (kas tai yra) ir vieną ar daugiau **sąsajų** (ką jis gali). Tipas lemia piktogramą ir žodžius, kuriuos supranta asistentai. Sąsajos lemia, kurios komandos pasiekia jūsų srautą.

Alexa gauna visas sąsajas. Google gauna sąsajas, kurioms yra atitinkama Google funkcija, ir tik tų tipų įrenginiams, kuriuos Google palaiko. Atskirų įrenginių Alexa ir Google nereikia.

## Įrenginių tipai {#types}

| Įrenginio tipas | Alexa | Google | Tinka |
|---|---|---|---|
| Šviestuvas / lemputė | Taip | Taip | Lempos, lemputės, LED juostos |
| Išmanusis kištukas / lizdas | Taip | Taip | Viskas, kas įjungta į lizdą: ventiliatoriai, šildytuvai, virduliai |
| Išmanusis jungiklis | Taip | Taip | Sieniniai jungikliai ir relės |
| Ventiliatorius | Taip | Taip | Ventiliatoriai su greičiais |
| Vidaus žaliuzės, Lauko žaliuzės | Taip | Taip | Žaliuzės, užuolaidos, markizės |
| Termostatas / ŠVOK | Taip | Taip | Šildymas, oro kondicionavimas |
| Išmanusis užraktas | Taip | Taip | Durų užraktai |
| Veikla / scena | Taip | Taip | Keli įrenginiai vienu metu („movie night“) |
| Multimedija | Taip | Taip | Televizoriai, medijos grotuvai, imtuvai |
| Garsiakalbis | Taip | Taip | Stiprintuvai ir garsiakalbiai |
| Kontaktinis jutiklis | Taip | Taip | Durys ir langai |
| Judesio jutiklis | Taip | Ne | Judesio davikliai |
| Temperatūros / drėgmės jutiklis | Taip | Ne | Kambario ar lauko temperatūra ir drėgmė |
| Išplėstinis / kitas | Taip | Ne | Visa kita (tik Alexa) |

## Sąsajos {#interfaces}

| Sąsaja | Ką galite pasakyti | Alexa | Google |
|---|---|---|---|
| Maitinimas | „Turn on Kitchen Light“ | Taip | Taip |
| Ryškumas | „Set Lounge Light to 50%“, „Dim Lounge Light“ | Taip | Lygio nustatymas |
| Spalva | „Set Lounge Light to green“ | Taip | Taip |
| Spalvos temperatūra | „Set Lounge Light to warm white“, „Make it cooler“ | Taip | Atspalvio nustatymas |
| Procentai | „Set Bedroom Fan to 50%“ | Taip | Ne |
| Diapazonas | „Open Kitchen Blind“, „Set the fan speed to 3“ | Taip | Žaliuzės, ventiliatoriai ir termostatai |
| Termostatas | „Set Thermostat to 21 degrees“ | Taip | Taip |
| Užraktas | „Lock Front Door“ | Taip | Taip, su pasirenkamu PIN |
| Scena | „Turn on Movie Night“ | Taip | Taip |
| Įvestis | „Change the input to HDMI 1 on AV Receiver“ | Taip | Taip |
| Kanalas | „Change channel to 101 on Lounge TV“ | Taip | Pagal numerį |
| Atkūrimas | „Pause Kitchen TV“ | Taip | Pristabdyti, tęsti, sustabdyti, kitas, ankstesnis |
| Garsiakalbis | „Set the volume on AV Receiver to 50“ | Taip | Garsumas ir nutildymas |
| Garsiakalbis (paprastas) | „Turn up the volume on AV Receiver“ | Taip | Ne |
| Kontaktinis jutiklis | „Is Kitchen Window open?“ | Taip | Taip |
| Judesio jutiklis | Paleidžia Alexa rutiną | Taip | Ne |
| Temperatūros jutiklis | „What is the temperature in the Lounge?“ | Taip | Ne |
| Drėgmės jutiklis | Rodoma su įrenginiu; Alexa nenurodo jokių balso užklausų drėgmei | Taip | Tik termostatai |

Node-RED mazgų versija 0.5.0 perduoda kiekvieną šios lentelės komandą į jūsų srautą, kad ir kuris asistentas ją siųstų. Kas atkeliauja, rasite [kiekvienos sąsajos pranešimuose](/help/reference/messages). Įvesčių pavadinimai pateikti skyriuje [Televizoriai ir imtuvai](/help/recipes/locks-scenes-media#inputs).

## Ką verta žinoti {#notes}

- **Termostatai** turi vieną tikslinę temperatūrą. Termostatai su atskiromis šildymo ir vėsinimo tikslinėmis temperatūromis nepalaikomi. Jiems reikia režimo Šildymas arba Vėsinimas (Alexa reikalauja bent vieno). Temperatūros į jūsų srautą ateina paties įrenginio skale – tiek iš Alexa, tiek iš Google. Farenheito termostatui, kurį naudojate su Google, reikia Node-RED mazgų 0.6.0 versijos.
- **Diapazonas** žaliuzėms yra nuo 0 (uždaryta) iki 100 (atidaryta), kitiems įrenginiams nuo 0 iki 10: mažas (1), vidutinis (5) ir didelis (10).
- **Rodyti kaip užuolaidą Google Home** (Vidaus žaliuzės) siunčia žaliuzes į Google kaip užuolaidą, kuri priima tas pačias komandas. Alexa ir toliau gauna žaliuzes.
- **Spalvos temperatūrai** reikia diapazono sveikaisiais kelvinais nuo 1000 iki 10000. Alexa įvardyti atspalviai yra nuo 2200 (šilta balta) iki 7000 (šalta balta).
- **Garsiakalbiui (paprastam)** negalima nustatyti garsumo. Alexa jį pagarsina arba patylina žingsniais.
- **Jutikliai** komandų nepriima. Įjunkite **Pranešti būseną** ir siųskite jų būseną iš savo srauto.
- **Drėgmė** gali būti pridėta prie temperatūros jutiklio arba termostato. Tam reikia Node-RED mazgų versijos 0.6.0, kurie siunčia `humidity` paslaugai.
- Alexa funkcijos skiriasi pagal šalį ir kalbą. Amazon jas pateikia savo [sąsajų sąraše](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Pavadinimai Alexa ir Google dokumentacijoje {#names}

Amazon ir Google kiekvienai sąsajai turi savo pavadinimą. Pagal šiuos pavadinimus jų ieškokite [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) ir [Google](https://developers.home.google.com/cloud-to-cloud/traits) kūrėjų dokumentacijoje.

| Sąsaja | Alexa sąsaja | Google savybė |
|---|---|---|
| Maitinimas | `Alexa.PowerController` | `OnOff` |
| Ryškumas | `Alexa.BrightnessController` | `Brightness` |
| Spalva | `Alexa.ColorController` | `ColorSetting` |
| Spalvos temperatūra | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Procentai | `Alexa.PercentageController` | nėra |
| Diapazonas | `Alexa.RangeController` | `OpenClose` (žaliuzės), `FanSpeed` (ventiliatoriai ir termostatai) |
| Termostatas | `Alexa.ThermostatController`, viena nustatytoji vertė | `TemperatureSetting` |
| Užraktas | `Alexa.LockController` | `LockUnlock` |
| Scena | `Alexa.SceneController` | `Scene` |
| Įvestis | `Alexa.InputController` | `InputSelector` |
| Kanalas | `Alexa.ChannelController` | `Channel` |
| Atkūrimas | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Garsiakalbis | `Alexa.Speaker` | `Volume` |
| Garsiakalbis (paprastas) | `Alexa.StepSpeaker` | nėra |
| Kontaktinis jutiklis | `Alexa.ContactSensor` | `OpenClose` |
| Judesio jutiklis | `Alexa.MotionSensor` | nėra |
| Temperatūros jutiklis | `Alexa.TemperatureSensor` | nėra |
| Drėgmės jutiklis | `Alexa.HumiditySensor` | `TemperatureSetting` (kambario drėgmė, termostatai) |
