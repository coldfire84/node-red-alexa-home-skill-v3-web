---
title: "Må gjennomgås": hva det betyr og hvordan du retter det
summary: Enheter som ble lagret før de nåværende kontrollene, kan trenge en endring. Her står hvert problem og hvordan du retter det.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

En **Må gjennomgås**-merking ved en enhet under **Mine enheter** betyr at enheten ble lagret før nettstedet kontrollerte enheter slik det gjør nå. De fleste slike enheter fungerer fortsatt. Noen problemer holder en enhet utenfor Alexa til du retter dem.

Velg merkingen for å åpne skjemaet for enheten ved listen over problemer. Du kan lagre andre endringer og rette problemene når det passer deg.

## Navn {#friendlyName}

**Virkning:** et navn med andre skilletegn enn apostrofer (for eksempel *Lampe #2*) kommer kanskje ikke fram til Alexa i det hele tatt, så enheten mangler i Alexa-appen.

**Løsning:** gi den nytt navn med bare bokstaver, tall, mellomrom og apostrofer. Bruk deretter det nye navnet med Alexa og oppdater eventuelle rutiner. Se [navngi enheter](/help/devices/naming).

## Beskrivelse {#description}

**Virkning:** Alexa trenger en beskrivelse på 1 til 128 tegn. Til du retter det, får Alexa en forkortet beskrivelse, eller "Device controlled by Node-RED" hvis det ikke finnes noen.

**Løsning:** skriv inn en kort beskrivelse, for eksempel *Lampen ved sofaen*.

## Enhetstype {#displayCategories}

**Virkning:** til du retter det, får Alexa beskjed om at enheten er **Avansert/annet**, en type Google ikke støtter.

**Løsning:** velg typen i listen som passer best.

## Grensesnitt {#capabilities}

**Virkning:** et grensesnitt som nettstedet ikke kjenner, gjør ingenting; en enhet trenger minst ett grensesnitt som nettstedet kjenner.

**Løsning:** velg minst ett grensesnitt fra listen.

## Termostatmoduser {#thermostatModes}

**Virkning:** til termostaten har Varme eller Kjøling, får Alexa beskjed om at den har Varme.

**Løsning:** kryss av for Varme, Kjøling eller begge.

## Temperaturskala {#temperatureScale}

**Virkning:** til en skala er valgt, får Alexa og Google beskjed om Celsius.

**Løsning:** velg Celsius eller Fahrenheit.

## Temperaturområde {#temperatureRange}

**Virkning:** Alexa og Google bruker dette området til å avvise innstillinger utenfor det, så et minimum over maksimum gjør at det slutter å fungere.

**Løsning:** skriv inn et minimum under maksimum, eller la begge stå tomme.

## Område for fargetemperatur {#colorTemperatureRange}

**Virkning:** området forteller Alexa og Google hvilke nyanser av hvitt lyset kan vise. Alexas nyanser går fra 2200 (varmhvit) til 7000 (kaldhvit).

**Løsning:** skriv inn hele tall fra 1000 til 10000, med minimum under maksimum.

## Sjekk at det fungerte {#check}

Når du har lagret, forsvinner merkingen, og enheten sendes til Alexa og Google på nytt i løpet av noen sekunder.
