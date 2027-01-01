---
title: Appen visar fel status
summary: När Alexa- eller Google-appen visar en lampa som släckt fast den är tänd, eller en gammal temperatur.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Apparna visar den senaste status som ditt flöde rapporterade. Om den är fel rapporterar flödet inte en ändring.

1. **Är Rapportera status på** för enheten? Se [rapportera status](/help/state/report-state).
2. **Får statusnoden ändringen?** Lägg till en debug-nod före statusnoden. Ändringar som görs på själva enheten (dess knapp, en timer) behöver en out-of-band-uppdatering från ditt flöde.
3. **Har meddelandet rätt format?** Det måste vara `msg.payload.state` med rätt namn och värden. Se [statusmeddelanden](/help/reference/state-messages). Leta efter varningar i felsökningspanelen (debug) i Node-RED: statusnoden säger vad som ska rättas, till exempel `brightness must be a whole number from 0 to 100; got 500`.
4. **Är `msg.acknowledge` true?** När Auto Acknowledge är avstängt kommer kommandon med `false` och deras status rapporteras inte.
5. **Relativa ändringar:** för "brighter" eller "raise the temperature" lägger statusnoden till ändringen på den senaste status den rapporterade. Version 0.6.0 av Node-RED-noderna behåller den statusen när du gör en deploy, och efter att Node-RED har startat använder den den senaste status som tjänsten har, när den väl har fått enhetslistan. Äldre versioner känner inte till statusen efter en start eller en deploy. Skicka enhetens verkliga status från ditt flöde en gång, och efter varje ändring som görs på själva enheten.
6. **Samma värde två gånger:** en upprepning av den senaste status som ditt flöde skickade ignoreras, och uppdateringar inom en halv sekund från varandra slås ihop. Rapportera resultatet (`volume: 40`) i stället för en ändring (`volumeDelta: 5`) när du kan, så att appen visar det verkliga värdet.
