---
title: Įrenginių tipai ir ką palaiko kiekvienas asistentas
summary: Pasirinkite tinkamą tipą ir sąsajas ir sužinokite, ką su jais daro Alexa ir Google.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Kiekvienas įrenginys turi **įrenginio tipą** (kas tai yra) ir vieną ar daugiau **sąsajų** (ką jis gali). Tipas lemia piktogramą ir žodžius, kuriuos supranta asistentai; sąsajos lemia, kurios komandos pasiekia jūsų srautą.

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
| Kontaktinis jutiklis | Taip | Ne | Durys ir langai |
| Judesio jutiklis | Taip | Ne | Judesio davikliai |
| Temperatūros jutiklis | Taip | Ne | Kambario ar lauko temperatūra |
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
| Įvestis | „Change the input to HDMI 1 on AV Receiver“ | Taip | Neperduodama į Node-RED |
| Kanalas | „Change channel to 101 on Lounge TV“ | Taip | Neperduodama į Node-RED |
| Atkūrimas | „Pause Kitchen TV“ | Taip | Ne |
| Garsiakalbis | „Set the volume on AV Receiver to 50“ | Taip | Tik garsumas |
| Garsiakalbis (paprastas) | „Turn up the volume on AV Receiver“ | Taip | Ne |
| Kontaktinis jutiklis | „Is Kitchen Window open?“ | Taip | Ne |
| Judesio jutiklis | Paleidžia Alexa rutiną | Taip | Ne |
| Temperatūros jutiklis | „What is the temperature in the Lounge?“ | Taip | Ne |

„Neperduodama į Node-RED“: paslauga šias Google komandas gauna, tačiau dabartiniai Node-RED mazgai (versija 0.4.68) jų neperduoda į jūsų srautą, o vietoj to rodo įspėjimą „Google Assistant command unsupported!“. Joms naudokite Alexa.

## Ką verta žinoti {#notes}

- **Termostatams** reikia režimo Šildymas arba Vėsinimas (Alexa reikalauja bent vieno). Google visada naudoja Celsijaus laipsnius, nesvarbu, kokią skalę nustatėte, todėl termostatui, kurį valdote su Google, naudokite Celsijaus skalę.
- **Diapazonas** žaliuzėms yra nuo 0 (uždaryta) iki 100 (atidaryta), kitiems įrenginiams – nuo 0 iki 10: mažas (1), vidutinis (5) ir didelis (10).
- **Spalvos temperatūrai** reikia diapazono sveikaisiais kelvinais nuo 1000 iki 10000. Alexa įvardyti atspalviai yra nuo 2200 (šilta balta) iki 7000 (šalta balta).
- **Jutikliai** komandų nepriima. Įjunkite **Pranešti būseną** ir siųskite jų būseną iš savo srauto.
- Alexa funkcijos skiriasi pagal šalį ir kalbą. Amazon jas pateikia savo [sąsajų sąraše](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
