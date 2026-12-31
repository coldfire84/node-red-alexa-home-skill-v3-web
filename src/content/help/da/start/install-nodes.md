---
title: Installer Node-RED-noderne
summary: Tilføj noderne til Node-RED, og log ind med din konto.
order: 4
step: 3
source: 2
contexts: linking
---

## Installer {#install}

1. I Node-RED skal du åbne hovedmenuen (de tre streger øverst til højre) og vælge **Manage palette**.
2. Åbn fanen **Install**, og søg efter `node-red-contrib-alexa-smart-home`.
3. Vælg **Install**. Noderne vises i paletten i gruppen **alexa**.

![Node-RED-paletten, hvor noderne søges frem og installeres](/static/help/install-nodes.webp)

## Log ind {#sign-in}

1. Træk en **alexa-smart-home-v3**-node ind på dit arbejdsområde, og dobbeltklik på den.
2. Ud for **Account** skal du vælge blyantknappen for at tilføje en konto.
3. Indtast dit brugernavn [[username]] og din adgangskode til dette websted, og vælg derefter **Add**.
4. Vælg din enhed på listen **Device**. Hvis du lige har tilføjet den, så brug opdateringsknappen ved siden af listen.
5. Vælg **Done** og derefter **Deploy**.

![Nodens kontoindstillinger med felterne til brugernavn og adgangskode](/static/help/account-config.webp)

```tip
Lad **MQTT Hostname** og **Web API Hostname** være, som de er. Du tilføjer din konto én gang og bruger den i alle dine flows.
```

## Tjek, at det virkede {#check}

Under noden ser du en grøn prik og **connected**. Hvis der står **disconnected**, så se [Noden siger disconnected](/help/troubleshoot/node-disconnected).

## Opdatér {#update}

1. Åbn hovedmenuen i Node-RED, og vælg **Manage palette**.
2. Find `node-red-contrib-alexa-smart-home` under fanen **Nodes**, og vælg **update to** med det nye versionsnummer.
3. Genstart Node-RED, når du bliver bedt om det. Den nye version kører efter genstarten.

Når Node-RED har forbindelse igen, viser **Mine enheder** den nye version under **Tilføjelse**.
