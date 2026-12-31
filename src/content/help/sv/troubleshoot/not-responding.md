---
title: Alexa säger att enheten inte svarar
summary: Kontroller i ordning, för en enhet eller för alla.
order: 1
source: 3
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Ringa först in problemet.

- **Har alla enheter slutat fungera?** Börja med kontroll 1 till 3, för kontot och anslutningen till Node-RED.
- **En enhet?** Börja med kontroll 4 till 6, för den enhetens flöde.
- **Har det aldrig fungerat?** Gå igenom [Kom igång](/help/start) igen, steg för steg.

## 1. Kontrollera att noden är ansluten {#connected}

Titta under valfri **alexa-smart-home-v3**-nod i Node-RED. Där ska det stå **connected** med en grön punkt. Om inte, se [Noden visar disconnected](/help/troubleshoot/node-disconnected).

## 2. Kontrollera att kommandot når Node-RED {#debug}

Lägg till en **debug**-nod efter enhetens **alexa-smart-home-v3**-nod, ställ in den på att visa hela meddelandet och välj Deploy. Ge röstkommandot igen och håll ögonen på felsökningspanelen.

- Om ett meddelande kommer fram fungerar tjänsten och noden. Gå till kontroll 4.
- Om inget meddelande kommer fram, gå till kontroll 3.

## 3. Kontrollera att kontot är länkat {#linked}

Öppna Alexa- eller Google Home-appen och kontrollera att skillen eller tjänsten fortfarande är länkad. Om du har bytt lösenord eller tagit bort kopplingarna, länka igen: [Anslut Alexa](/help/start/connect-alexa) eller [Anslut Google Home](/help/start/connect-google).

## 4. Kontrollera att noden bekräftar kommandot {#acknowledge}

När **Auto Acknowledge** är avstängt måste ditt flöde svara inom 2 sekunder, annars säger Alexa att enheten inte svarar. Slå på det igen, eller se [bekräfta kommandon](/help/state/acknowledge).

## 5. Kontrollera inställningen Rapportera status {#report-state}

Om **Rapportera status** är på men ditt flöde aldrig skickar status, kan Alexa visa att enheten inte svarar. Skicka status, eller stäng av Rapportera status. Se [rapportera status](/help/state/report-state).

## 6. Kontrollera enhetens namn {#renamed}

Alexa använder det nya namnet några sekunder efter att du har sparat. Kontrollera att namnet du säger stämmer med namnet under **Mina enheter**, och uppdatera rutiner som använde det gamla.

## Om det fortfarande inte fungerar {#still}

Kontrollera om du har nått en [gräns](/help/troubleshoot/limits), och se sedan [be om hjälp](/help/troubleshoot/asking-for-help).
