---
title: "Behöver granskas": vad det betyder och hur du åtgärdar det
summary: Enheter som sparades före de nuvarande kontrollerna kan behöva ändras. Här finns varje problem och hur du åtgärdar det.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

En **Behöver granskas**-markering bredvid en enhet under **Mina enheter** betyder att enheten sparades innan webbplatsen kontrollerade enheter som den gör nu. De flesta sådana enheter fortsätter att fungera. Vissa problem håller en enhet borta från Alexa tills du åtgärdar dem.

Välj markeringen för att öppna enhetens formulär vid listan över problem. Du kan spara andra ändringar och åtgärda problemen när det passar dig.

## Namn {#friendlyName}

**Effekt:** ett namn med andra skiljetecken än apostrofer (till exempel *Lampa #2*) kanske inte når Alexa alls, så enheten saknas i Alexa-appen.

**Åtgärd:** byt namn och använd bara bokstäver, siffror, mellanslag och apostrofer. Använd sedan det nya namnet med Alexa och uppdatera eventuella rutiner. Se [namnge enheter](/help/devices/naming).

## Beskrivning {#description}

**Effekt:** Alexa behöver en beskrivning på 1 till 128 tecken. Tills du åtgärdar det får Alexa en förkortad beskrivning, eller "Device controlled by Node-RED" om det inte finns någon.

**Åtgärd:** skriv en kort beskrivning, till exempel *Lampan vid soffan*.

## Enhetstyp {#displayCategories}

**Effekt:** tills du åtgärdar det får Alexa veta att enheten är **Avancerat/annat**, en typ som Google inte stöder.

**Åtgärd:** välj den typ i listan som passar bäst.

## Gränssnitt {#capabilities}

**Effekt:** ett gränssnitt som webbplatsen inte känner till gör ingenting; en enhet behöver minst ett gränssnitt som webbplatsen känner till.

**Åtgärd:** välj minst ett gränssnitt i listan.

## Termostatlägen {#thermostatModes}

**Effekt:** tills termostaten har Värme eller Kyla får Alexa veta att den har Värme.

**Åtgärd:** markera Värme, Kyla eller båda.

## Temperaturskala {#temperatureScale}

**Effekt:** tills en skala är vald får Alexa och Google veta att Celsius används.

**Åtgärd:** välj Celsius eller Fahrenheit.

## Temperaturintervall {#temperatureRange}

**Effekt:** Alexa och Google använder intervallet för att avvisa inställningar utanför det, så ett minimum över maximum gör att det slutar fungera.

**Åtgärd:** ange ett minimum under maximum, eller lämna båda tomma.

## Intervall för färgtemperatur {#colorTemperatureRange}

**Effekt:** intervallet talar om för Alexa och Google vilka nyanser av vitt lampan kan visa. Alexas nyanser går från 2200 (varmvitt) till 7000 (kallvitt).

**Åtgärd:** ange heltal från 1000 till 10000, med minimum under maximum.

## Kontrollera att det fungerade {#check}

När du har sparat försvinner markeringen och enheten skickas till Alexa och Google igen inom några sekunder.
