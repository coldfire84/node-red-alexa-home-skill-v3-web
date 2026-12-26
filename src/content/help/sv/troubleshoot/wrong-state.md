---
title: Appen visar fel status
summary: När Alexa- eller Google-appen visar en lampa som släckt fast den är tänd, eller en gammal temperatur.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Apparna visar den senaste status som ditt flöde rapporterade. Om den är fel rapporterar flödet inte en ändring.

1. **Är Rapportera status på** för enheten? Se [rapportera status](/help/state/report-state).
2. **Får statusnoden ändringen?** Lägg till en debug-nod före statusnoden. Ändringar som görs på själva enheten (dess knapp, en timer) behöver en out-of-band-uppdatering från ditt flöde.
3. **Har meddelandet rätt format?** Det måste vara `msg.payload.state` med rätt namn och värden. Se [statusmeddelanden](/help/reference/state-messages). Leta efter varningar i felsökningspanelen (debug) i Node-RED.
4. **Är `msg.acknowledge` true?** När Auto Acknowledge är avstängt kommer kommandon med `false` och deras status rapporteras inte.
5. **Relativa ändringar:** "brighter" eller "raise the temperature" blir inte status. Rapportera det resulterande värdet i stället.
6. **Samma värde två gånger:** en uppdatering som är identisk med den förra ignoreras, så upprepade små ändringar kan gå förlorade. Rapportera resultatet (`volume: 40`), inte en ändring (`volumeDelta: 5`).
