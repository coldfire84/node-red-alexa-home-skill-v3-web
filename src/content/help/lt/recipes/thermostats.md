---
title: "Termostatai: temperatūra ir režimas"
summary: Nustatykite tikslinę temperatūrą ir režimą ir rodykite kambario temperatūrą.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Įrenginio tipas:** Termostatas / ŠVOK. **Sąsaja:** Termostatas. Naujame įrenginyje kartu pažymimas Temperatūros jutiklis, kad būtų pranešama kambario temperatūra; nuimkite žymėjimą, jei jūsų termostatas neturi jutiklio. Pridėkite Drėgmė, kad būtų pranešama ir drėgmė; Google rodo abi. Pasirinkite režimus, kuriuos turi jūsų šildymas; būtinas Šildymas arba Vėsinimas. Įjunkite **Pranešti būseną**. Termostatas turi vieną tikslinę temperatūrą: termostatai su atskiromis šildymo ir vėsinimo tikslinėmis temperatūromis nepalaikomi.

Google rodo drėgmę tik tol, kol termostatas praneša savo režimą, tikslinę temperatūrą ir kambario temperatūrą.

```warning
Farenheito skalės termostatui, naudojamam su Google, reikia Node-RED mazgų versijos 0.6.0, kurie Google komandas pažymi įrenginio skale.
```

## Ką galite pasakyti {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, set [[device|Hall Thermostat]] to heat"
```

## Srautas {#flow}

Funkcija įsimena tikslinę temperatūrą ir režimą, praneša juos kaip būseną ir perduoda derinimo (debug) mazgui: pakeiskite jį savo šildymo mazgais. Apatinė eilė praneša kambario temperatūrą iš Tasmota jutiklio.

```flow thermostats
```

## Importuokite {#import}

1. Pasirinkite **Kopijuoti srautą**, tada Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**. Įklijuokite ir pasirinkite **Import**.
2. Dukart spustelėkite kiekvieną mazgą **alexa-smart-home-v3** (ir jo būsenos mazgą), pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
3. Mazge **tele/hall-sensor/SENSOR** pasirinkite savo MQTT tarpininką ir pakeiskite temą į savo jutiklio temą.
4. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Kas atkeliauja į jūsų srautą {#messages}

| Jūs sakote | msg.command | msg.payload |
|---|---|---|
| „set to 21 degrees“ | `SetTargetTemperature` | `21` |
| „raise the temperature“ (tik Alexa) | `AdjustTargetTemperature` | `1` arba `-1` |
| „set to heat“ | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` arba `ON` (tik Google) |

Temperatūros iš Alexa ir iš Google atkeliauja paties įrenginio skale, o `msg.temperatureScale` būna `CELSIUS` arba `FAHRENHEIT`. Kitos skalės užklausą paslauga konvertuoja iki artimiausios pusės Celsijaus laipsnio arba sveiko Farenheito laipsnio. Temperatūra už įrenginiui nustatyto diapazono ribų atmetama dar nepasiekusi jūsų srauto. Pakeitimas taip pat tikrinamas, kai paslauga jau žino tikslinę temperatūrą, todėl praneškite ją iš savo srauto.

## Režimas Įjungta {#on}

Įjungta yra Google režimas. Kai Google termostatą įjungia, jūsų srautas gauna `SetThermostatMode` su `ON`. Google tai reiškia „grįžk į režimą, kuris buvo prieš išjungiant“. Būsenos mazgas nepriima `ON` kaip `thermostatMode`, todėl jo nepraneškite. Grąžinkite šildymą į paskutinį režimą ir praneškite tą režimą, pavyzdžiui, `HEAT`. Aukščiau esantis srautas taip ir daro.
