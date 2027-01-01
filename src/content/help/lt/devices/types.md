---
title: Įrenginių tipai ir ką palaiko kiekvienas asistentas
summary: Pasirinkite tinkamą tipą ir sąsajas ir sužinokite, ką su jais daro Alexa ir Google.
order: 1
source: 7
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
| Judesio jutiklis | Taip | Taip | Judesio davikliai |
| Temperatūros / drėgmės jutiklis | Taip | Taip | Kambario ar lauko temperatūra ir drėgmė |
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
| Scena | „Turn on Movie Night“ | Įjungimas, o kai nustatyta, ir išjungimas | Įjungimas, o kai nustatyta, ir išjungimas |
| Įvestis | „Change the input to HDMI 1 on AV Receiver“ | Taip | Taip |
| Kanalas | „Change channel to 101 on Lounge TV“ | Taip | Pagal numerį |
| Atkūrimas | „Pause Kitchen TV“ | Taip | Pristabdyti, tęsti, sustabdyti, kitas, ankstesnis |
| Garsiakalbis | „Set the volume on AV Receiver to 50“ | Taip | Garsumas ir nutildymas |
| Garsiakalbis (paprastas) | „Turn up the volume on AV Receiver“ | Taip | Garsinimas ir tylinimas, nutildymas |
| Kontaktinis jutiklis | „Is Kitchen Window open?“ | Taip | Taip |
| Judesio jutiklis | Paleidžia Alexa rutiną | Taip | Rodomas Google Home programėlėje |
| Temperatūros jutiklis | „What is the temperature in the Lounge?“ | Taip | Taip |
| Drėgmės jutiklis | Rodoma su įrenginiu; Alexa nenurodo jokių balso užklausų drėgmei | Taip | Taip |

Node-RED mazgų versija 0.5.0 perduoda kiekvieną šios lentelės komandą į jūsų srautą, kad ir kuris asistentas ją siųstų. Kas atkeliauja, rasite [kiekvienos sąsajos pranešimuose](/help/reference/messages). Įvesčių pavadinimai pateikti skyriuje [Televizoriai ir imtuvai](/help/recipes/locks-scenes-media#inputs).

## Ką verta žinoti {#notes}

- **Termostatai** turi vieną tikslinę temperatūrą. Termostatai su atskiromis šildymo ir vėsinimo tikslinėmis temperatūromis nepalaikomi. Jiems reikia režimo Šildymas arba Vėsinimas (Alexa reikalauja bent vieno). Temperatūros į jūsų srautą ateina paties įrenginio skale – tiek iš Alexa, tiek iš Google. Farenheito termostatui, kurį naudojate su Google, reikia Node-RED mazgų 0.6.0 versijos.
- **Diapazonas** žaliuzėms yra nuo 0 (uždaryta) iki 100 (atidaryta), kitiems įrenginiams nuo 0 iki 10: mažas (1), vidutinis (5) ir didelis (10).
- **Rodyti kaip užuolaidą Google Home** (Vidaus žaliuzės) siunčia žaliuzes į Google kaip užuolaidą, kuri priima tas pačias komandas. Alexa ir toliau gauna žaliuzes.
- **Spalvos temperatūrai** reikia diapazono sveikaisiais kelvinais nuo 1000 iki 10000. Alexa įvardyti atspalviai yra nuo 2200 (šilta balta) iki 7000 (šalta balta).
- **Garsiakalbiui (paprastam)** negalima nustatyti garsumo. Alexa ir Google jį pagarsina arba patylina žingsniais.
- **Galima išjungti** (Veikla / scena) leidžia scenai pasakyti „turn off“. Žr. [scenos išjungimas](/help/recipes/locks-scenes-media#scene-off).
- Kad veiktų **Garsiakalbis (paprastas)** su Google ir **Galima išjungti**, reikia Node-RED mazgų versijos 0.5.0. Šios parinktys siūlomos, kai paslauga jūsų paskyroje pamato bridge'ą su šia versija ir nė vieno senesnio.
- **Jutikliai** komandų nepriima. Įjunkite **Pranešti būseną** ir siųskite jų būseną iš savo srauto. Google rodo jutiklį, kai paslauga nusiunčia Google jūsų įrenginių sąrašą, o jo rodmenį, kai jūsų srautas jį praneša.
- Termostato temperatūros diapazonas taip pat siunčiamas į Google, todėl Google siūlo tik to diapazono temperatūras.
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
| Garsiakalbis (paprastas) | `Alexa.StepSpeaker` | `Volume` (vienpusis, be garsumo lygio) |
| Kontaktinis jutiklis | `Alexa.ContactSensor` | `OpenClose` |
| Judesio jutiklis | `Alexa.MotionSensor` | `OccupancySensing` |
| Temperatūros jutiklis | `Alexa.TemperatureSensor` | `TemperatureSetting` (kambario temperatūra) |
| Drėgmės jutiklis | `Alexa.HumiditySensor` | `HumiditySetting` (jutikliai), `TemperatureSetting` (termostatai) |
