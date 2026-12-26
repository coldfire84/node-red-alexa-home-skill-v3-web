---
title: "Skal gennemgås": hvad det betyder, og hvordan du løser det
summary: Enheder, der blev gemt før de nuværende kontroller, skal måske ændres. Her står hvert problem og løsningen.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

En **Skal gennemgås**-markering ved en enhed under **Mine enheder** betyder, at enheden blev gemt, før webstedet kontrollerede enheder, som det gør nu. De fleste af den slags enheder virker stadig. Nogle problemer holder en enhed ude af Alexa, indtil du løser dem.

Vælg markeringen for at åbne enhedens formular ved listen over problemer. Du kan gemme andre ændringer og løse problemerne, når det passer dig.

## Navn {#friendlyName}

**Virkning:** et navn med andre tegn end apostroffer (for eksempel *Lampe #2*) når måske slet ikke frem til Alexa, så enheden mangler i Alexa-appen.

**Løsning:** omdøb den, så navnet kun har bogstaver, tal, mellemrum og apostroffer. Brug derefter det nye navn med Alexa, og opdater eventuelle rutiner. Se [navngivning af enheder](/help/devices/naming).

## Beskrivelse {#description}

**Virkning:** Alexa skal have en beskrivelse på 1 til 128 tegn. Indtil du retter den, får Alexa en forkortet beskrivelse eller "Device controlled by Node-RED", hvis der ikke er nogen.

**Løsning:** skriv en kort beskrivelse, for eksempel *Lampen ved sofaen*.

## Enhedstype {#displayCategories}

**Virkning:** indtil du retter den, får Alexa at vide, at enheden er **Avanceret/andet**, en type, som Google ikke understøtter.

**Løsning:** vælg den type på listen, der passer bedst.

## Grænseflader {#capabilities}

**Virkning:** en grænseflade, som webstedet ikke kender, gør ingenting; en enhed skal have mindst én, som webstedet kender.

**Løsning:** vælg mindst én grænseflade på listen.

## Termostattilstande {#thermostatModes}

**Virkning:** indtil termostaten har Varme eller Køling, får Alexa at vide, at den har Varme.

**Løsning:** sæt flueben ved Varme, Køling eller begge.

## Temperaturskala {#temperatureScale}

**Virkning:** indtil en skala er valgt, får Alexa og Google at vide, at det er Celsius.

**Løsning:** vælg Celsius eller Fahrenheit.

## Temperaturinterval {#temperatureRange}

**Virkning:** Alexa og Google bruger intervallet til at afvise indstillinger uden for det, så et minimum over maksimum får det til at holde op med at virke.

**Løsning:** indtast et minimum under maksimum, eller lad begge være tomme.

## Interval for farvetemperatur {#colorTemperatureRange}

**Virkning:** intervallet fortæller Alexa og Google, hvilke nuancer af hvid lyset kan vise. Alexas nuancer går fra 2200 (varm hvid) til 7000 (kold hvid).

**Løsning:** indtast hele tal fra 1000 til 10000, med minimum under maksimum.

## Tjek, at det virkede {#check}

Når du har gemt, forsvinder markeringen, og enheden sendes til Alexa og Google igen inden for få sekunder.
