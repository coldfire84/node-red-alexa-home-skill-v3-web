---
title: Noden visar disconnected
summary: När Node-RED inte kan ansluta till tjänsten.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED-noderna ansluter till tjänsten med ditt användarnamn och lösenord, över en krypterad anslutning.

1. **Verifierat konto?** Noderna kan inte ansluta förrän din e-postadress är verifierad.
2. **Användarnamn och lösenord:** dubbelklicka på noden, öppna ditt konto med pennknappen och välj **Check account**. Den visar om användarnamnet och lösenordet fungerar, och hur många enheter kontot har. Om du har bytt lösenord på den här webbplatsen anger du det nya här.
3. **Värdnamn:** **MQTT Hostname** och **Web API Hostname** ska vara som de är.
4. **Nätverk:** Node-RED behöver nå internet på port 8883 (MQTT över TLS) och port 443 (HTTPS). Version 0.5.0 av noderna använder bara port 8883 och kontrollerar serverns certifikat. Om port 8883 är blockerad kan noderna inte ansluta. Äldre versioner föll tillbaka till port 1883 utan kryptering, och 0.5.0 gör aldrig det.
5. **Versioner:** version 0.5.0 av noderna kräver Node-RED 4.1 eller senare och Node.js 22.9 eller senare. På äldre versioner stannar du på version 0.4.
6. **Kontrollera ditt lösenord:** öppna [/api/v1/devices](/api/v1/devices) i webbläsaren och logga in med ditt användarnamn och lösenord. Du ska se en sida med text om dina enheter. Om du får ett fel, [återställ ditt lösenord](/lost-password).

Om tjänsten nekar anslutningen visar noden orsaken under sig, till exempel "refused: not authorized". Node-RED-loggen visar vad noderna gör, inklusive deras version när de ansluter. Se [be om hjälp](/help/troubleshoot/asking-for-help).
