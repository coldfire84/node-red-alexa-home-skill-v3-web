---
title: Lägg till din första enhet
summary: Beskriv en enhet så att Alexa och Google vet vad den kan göra.
order: 3
step: 2
source: 2
contexts: devices, device-form
---

En enhet på den här webbplatsen är en beskrivning av dess namn, vilken sorts enhet det är och vad den kan göra. Den riktiga enheten finns kvar i ditt hem och styrs av ditt flöde i Node-RED.

1. Öppna **Mina enheter** i menyn högst upp på sidan och välj **Lägg till enhet**.
2. **Namn**: det du kommer att säga, till exempel *Vardagsrumslampa*. Använd bara bokstäver, siffror, mellanslag och apostrofer ([namnge enheter](/help/devices/naming)).
3. **Beskrivning**: en kort anteckning till dig själv, till exempel *Lampan vid soffan*. Alexa visar den i sin app.
4. **Enhetstyp**: välj det som passar bäst, till exempel **Lampa/glödlampa** eller **Smart kontakt/uttag**. Varje typ visar vilka assistenter som stöder den.
5. **Gränssnitt**: det du vill styra. För en enkel lampa väljer du **Ström**; lägg till **Ljusstyrka** om den går att dimra.
6. Låt **Rapportera status** vara avstängt tills vidare. Du kan slå på det senare, när ditt flöde skickar enhetens status.
7. Välj **Spara**.

```tip
Osäker på vilken typ du ska välja? [Enhetstyper](/help/devices/types) visar vad varje typ gör i Alexa och Google.
```

## Kontrollera att det fungerade {#check}

Enheten visas i din lista under **Mina enheter**. När Alexa eller Google är länkat skickas nya och ändrade enheter automatiskt till dem inom några sekunder.
