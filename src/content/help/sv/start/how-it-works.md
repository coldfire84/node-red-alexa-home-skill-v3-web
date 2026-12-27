---
title: Så fungerar det
summary: Vad som händer mellan "Alexa, turn on the lamp" och ditt flöde i Node-RED.
order: 1
source: 2
---

Den här webbplatsen kopplar Alexa och Google Home till ditt eget Node-RED. Du beskriver dina enheter här, länkar ditt Alexa- eller Google-konto och Node-RED tar emot varje kommando som ett meddelande som ditt flöde kan agera på.

```sources
```

```diagram
voice | Du säger | "Alexa, turn on the lamp"
cloud | Alexa eller Google | Skickar kommandot till den här webbplatsen
server | Den här webbplatsen | Skickar det vidare till ditt Node-RED över en säker anslutning
workflow | Ditt flöde | Tar emot msg.command och msg.payload
light-bulb | Din enhet | Slås på, och sedan kan ditt flöde rapportera dess nya status
```

## Det här behöver du {#what-you-need}

- Node-RED på en hemserver, en liten enkortsdator eller någon annan dator som alltid är på.
- Alexa-appen eller Google Home-appen i telefonen.
- Något att styra: smarta kontakter, lampor eller vad som helst som Node-RED kan prata med. Till att börja med behöver du ingen hårdvara alls: ditt första flöde visar bara kommandot i Node-RED.

## Stegen {#steps}

1. Skapa och verifiera ditt konto.
2. Lägg till din första enhet på den här webbplatsen.
3. Installera Node-RED-noderna och logga in med ditt konto.
4. Anslut Alexa, anslut Google Home eller båda.
5. Bygg ditt första flöde och prova ett röstkommando.

Varje steg tar några minuter. Du kan lägga till den andra assistenten när som helst senare.
