---
title: Installera Node-RED-noderna
summary: Lägg till noderna i Node-RED och logga in med ditt konto.
order: 4
step: 3
source: 2
contexts: linking
---

## Installera {#install}

1. Öppna huvudmenyn i Node-RED (de tre strecken uppe till höger) och välj **Manage palette**.
2. Öppna fliken **Install** och sök efter `node-red-contrib-alexa-smart-home`.
3. Välj **Install**. Noderna visas i paletten i gruppen **alexa**.

![Node-RED-paletten, där noderna söks fram och installeras](/static/help/install-nodes.webp)

## Logga in {#sign-in}

1. Dra en **alexa-smart-home-v3**-nod till din arbetsyta och dubbelklicka på den.
2. Bredvid **Account** väljer du pennknappen för att lägga till ett konto.
3. Ange ditt användarnamn [[username]] och ditt lösenord för den här webbplatsen och välj sedan **Add**.
4. Välj din enhet i listan **Device**. Om du nyss lade till den använder du uppdateringsknappen bredvid listan.
5. Välj **Done** och sedan **Deploy**.

![Nodens kontoinställningar, med fälten för användarnamn och lösenord](/static/help/account-config.webp)

```tip
Låt **MQTT Hostname** och **Web API Hostname** vara som de är. Du lägger till ditt konto en gång och använder det i alla dina flöden.
```

## Kontrollera att det fungerade {#check}

Under noden ser du en grön prick och **connected**. Om det står **disconnected**, se [Noden visar disconnected](/help/troubleshoot/node-disconnected).

## Uppdatera {#update}

1. Öppna huvudmenyn i Node-RED och välj **Manage palette**.
2. På fliken **Nodes** letar du upp `node-red-contrib-alexa-smart-home` och väljer **update to** med det nya versionsnumret.
3. Starta om Node-RED när du blir ombedd. Den nya versionen körs efter omstarten.

När Node-RED har anslutit igen visar **Mina enheter** den nya versionen under **Tillägg**.
