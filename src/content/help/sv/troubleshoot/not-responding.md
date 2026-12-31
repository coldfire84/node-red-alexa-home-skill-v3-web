---
title: Alexa säger att enheten inte svarar
summary: Kontroller i ordning, för en enhet eller för alla.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Ringa först in problemet.

- **Har alla enheter slutat fungera?** Börja med kontroll 1 till 3, för kontot och anslutningen till Node-RED.
- **En enhet?** Börja med kontroll 4 till 7, för den enhetens flöde.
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

När **Auto Acknowledge** är avstängt måste ditt flöde svara inom 1 sekund. Alexa slutar vänta efter ungefär 1,5 sekunder och Google efter 2 sekunder, och säger sedan att enheten inte svarar. Slå på det igen, eller se [bekräfta kommandon](/help/state/acknowledge).

## 5. Kontrollera inställningen Rapportera status {#report-state}

Om **Rapportera status** är på men ditt flöde aldrig skickar status, kan Alexa visa att enheten inte svarar. Skicka status, eller stäng av Rapportera status. Se [rapportera status](/help/state/report-state).

## 6. Kontrollera enhetens namn {#renamed}

Alexa använder det nya namnet några sekunder efter att du har sparat. Kontrollera att namnet du säger stämmer med namnet under **Mina enheter**, och uppdatera rutiner som använde det gamla.

## 7. Kontrollera din egen MQTT-broker {#local-broker}

Om dina enheter använder MQTT måste brokern i ditt hemnätverk (till exempel Mosquitto) vara igång. Om den är nere når kommandot Node-RED men inte enheten. Titta under dina **mqtt in**- och **mqtt out**-noder: där står det **connected** medan brokern är igång.

## Om det fortfarande inte fungerar {#still}

Läs Node-RED-loggen. Noderna skriver där vad de gör, med varningar som säger vad som gick fel. Den finns i terminalen där Node-RED körs, eller med Docker kör du `docker logs -f` med namnet på din Node-RED-container.

Kontrollera om du har nått en [gräns](/help/troubleshoot/limits), och se sedan [be om hjälp](/help/troubleshoot/asking-for-help).
