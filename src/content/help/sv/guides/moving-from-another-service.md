---
title: Byta från en annan tjänst
summary: Kör den här tjänsten parallellt med en annan, och flytta sedan över dina enheter.
order: 4
source: 1
related: start/how-it-works
---

Noderna för den här tjänsten och noderna för andra liknande tjänster kan köras sida vid sida, så du kan testa innan du byter.

1. Skapa ett konto här och följ [Kom igång](/help/start).
2. Lägg till dina enheter här. Ge dem andra namn medan båda tjänsterna körs, så att Alexa vet vilken du menar.
3. Kontrollera dina flöden: den här tjänsten skickar `msg.command` och `msg.payload` (se [meddelanden](/help/reference/messages)), svarsnoder använder `msg.acknowledge` och statusnoder förväntar sig `msg.payload.state`.
4. Byt ut den andra tjänstens noder mot de här, och ta sedan bort enheterna från den andra tjänsten och från Alexa-appen.

Tjänsterna delar inga uppgifter: du behöver ett nytt konto här och måste lägga in dina enheter igen.
