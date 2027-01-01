---
title: "Jutikliai: temperatūra, drėgmė, judesys ir kontaktas"
summary: Siųskite jutiklių rodmenis į Alexa ir Google, kad galėtumėte jų paklausti arba paleisti Alexa rutinas.
order: 6
source: 4
related: state/report-state, reference/state-messages
---

**Įrenginių tipai:** Temperatūros / drėgmės jutiklis, Judesio jutiklis, Kontaktinis jutiklis, kiekvienas su to paties pavadinimo sąsaja. Temperatūros jutikliui, kuris matuoja ir drėgmę, pridėkite sąsają **Drėgmė**. Kiekvienam įjunkite **Pranešti būseną**.
Jutikliai komandų nepriima: jūsų srautas siunčia jų rodmenis būsenos mazgui.

## Ką galite pasakyti {#say}

```say
"Alexa, what is the temperature in the lounge?"
"Alexa, is Back Door open?"
```

Amazon nenurodo jokių balso užklausų drėgmei: Alexa gauna rodmenį, o Alexa programėlė rodo jį su įrenginiu.

Judesio ar kontaktinis jutiklis taip pat gali paleisti Alexa rutiną: Alexa programėlėje sukurkite rutiną ir, nustatydami, kas ją paleidžia, skiltyje **Smart Home** pasirinkite jutiklį.

## Google Home programėlėje {#google}

Google rodo temperatūros, drėgmės, judesio ir kontaktinius jutiklius Google Home programėlėje su jų rodmenimis. Judesio jutiklis rodo, ar patalpa užimta.

```say
"Hey Google, what is the temperature in the lounge?"
```

Naujas jutiklis rodmenį rodo tik tada, kai jūsų srautas jį atsiunčia. Iki tol Google jį rodo kaip neparengtą.

## Srautas {#flow}

Trys eilės, po vieną kiekvienam jutikliui. Kiekviena klausosi Tasmota temos ir siunčia rodmenį to jutiklio būsenos mazgui. Kiekviename būsenos mazge pasirinkite skirtingą įrenginį. Pirmoji eilė siunčia ir drėgmę, kai jutiklis ją matuoja.

```flow sensors
```

## Ką siųsti {#state}

| Jutiklis | Siunčiama būsena |
|---|---|
| Temperatūra | `{ "temperature": 21.5 }` įrenginio skale |
| Drėgmė | `{ "humidity": 48 }`, santykinė drėgmė nuo 0 iki 100 (reikia Node-RED mazgų 0.6.0) |
| Judesys | `{ "motion": "DETECTED" }` arba `"NOT_DETECTED"` |
| Kontaktas | `{ "contact": "DETECTED" }` (atidaryta) arba `"NOT_DETECTED"` (uždaryta) |

Amazon reikalauja, kad tarp judesio jutiklio `DETECTED` ir `NOT_DETECTED` praeitų bent 30 sekundžių (žr. [Alexa.MotionSensor](https://developer.amazon.com/en-US/docs/alexa/device-apis/alexa-motionsensor.html)). Daugelis jutiklių tiek palaukia patys. Jei jūsiškis nusistato greičiau, sulaikykite `NOT_DETECTED` savo sraute, pavyzdžiui, mazgu trigger.

Daugumai automatizacijų pats Node-RED yra greitesnis ir patikimesnis nei Alexa rutina: Alexa naudokite, kai norite, kad ji kalbėtų arba valdytų įrenginius, kuriuos žino tik Alexa.
