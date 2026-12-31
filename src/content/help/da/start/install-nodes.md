---
title: Installer Node-RED-noderne
summary: Tilføj noderne til Node-RED, og log ind med din konto.
order: 4
step: 3
source: 3
contexts: linking
---

## Installer {#install}

1. I Node-RED skal du åbne hovedmenuen (de tre streger øverst til højre) og vælge **Manage palette**.
2. Åbn fanen **Install**, og søg efter `node-red-contrib-alexa-smart-home`.
3. Vælg **Install**. Noderne vises i paletten i gruppen **alexa**.

Version 0.5.0 af noderne kræver Node-RED 4.1 eller nyere og Node.js 22.9 eller nyere.

Du kan også installere dem fra en terminal. Kør `npm install node-red-contrib-alexa-smart-home` i din Node-RED-brugermappe (som regel `~/.node-red`, eller `/data` i Node-REDs Docker-container), og genstart derefter Node-RED.

![Node-RED-paletten, hvor noderne søges frem og installeres](/static/help/install-nodes.webp)

## Log ind {#sign-in}

1. Træk en **alexa-smart-home-v3**-node ind på dit arbejdsområde, og dobbeltklik på den.
2. Ud for **Account** skal du vælge blyantknappen for at tilføje en konto.
3. Indtast dit brugernavn [[username]] og din adgangskode til dette websted. Vælg **Check account** for at teste dem: den viser, hvor mange enheder din konto har. Vælg derefter **Add**.
4. Vælg din enhed på listen **Device**. Hvis du lige har tilføjet den, så brug opdateringsknappen ved siden af listen.
5. Vælg **Done** og derefter **Deploy**.

![Nodens kontoindstillinger med felterne til brugernavn og adgangskode](/static/help/account-config.webp)

```tip
Lad **MQTT Hostname** og **Web API Hostname** være, som de er. Du tilføjer din konto én gang og bruger den i alle dine flows.
```

```warning
Beskyt Node-RED-editoren med en adgangskode, som [Securing Node-RED](https://nodered.org/docs/user-guide/runtime/securing-node-red) beskriver, og videresend ikke dens port (1880) fra internettet. Alle, der kan åbne editoren, kan styre dine enheder.
```

## Tjek, at det virkede {#check}

Under noden ser du en grøn prik og **connected**. Hvis der står **disconnected**, så se [Noden siger disconnected](/help/troubleshoot/node-disconnected).

## Opdatér {#update}

1. Åbn hovedmenuen i Node-RED, og vælg **Manage palette**.
2. Find `node-red-contrib-alexa-smart-home` under fanen **Nodes**, og vælg **update to** med det nye versionsnummer.
3. Genstart Node-RED, når du bliver bedt om det. Den nye version kører efter genstarten.

Når Node-RED har forbindelse igen, viser **Mine enheder** den nye version under **Tilføjelse**.
