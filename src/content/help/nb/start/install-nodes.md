---
title: Installer Node-RED-nodene
summary: Legg til nodene i Node-RED, og logg på med kontoen din.
order: 4
step: 3
source: 2
contexts: linking
---

## Installer {#install}

1. I Node-RED åpner du hovedmenyen (de tre strekene øverst til høyre) og velger **Manage palette**.
2. Åpne fanen **Install**, og søk etter `node-red-contrib-alexa-smart-home`.
3. Velg **Install**. Nodene vises i paletten i gruppen **alexa**.

![Node-RED-paletten, der nodene søkes opp og installeres](/static/help/install-nodes.webp)

## Logg på {#sign-in}

1. Dra en **alexa-smart-home-v3**-node inn på arbeidsområdet, og dobbeltklikk på den.
2. Ved siden av **Account** velger du blyantknappen for å legge til en konto.
3. Skriv inn brukernavnet ditt [[username]] og passordet ditt for dette nettstedet, og velg deretter **Add**.
4. Velg enheten din fra listen **Device**. Hvis du nettopp la den til, bruker du oppdateringsknappen ved siden av listen.
5. Velg **Done** og deretter **Deploy**.

![Kontoinnstillingene for noden, med feltene for brukernavn og passord](/static/help/account-config.webp)

```tip
La **MQTT Hostname** og **Web API Hostname** være som de er. Du legger til kontoen din én gang og bruker den i alle flytene dine.
```

## Sjekk at det fungerte {#check}

Under noden ser du en grønn prikk og **connected**. Hvis det står **disconnected**, se [Noden sier disconnected](/help/troubleshoot/node-disconnected).

## Oppdater {#update}

1. I Node-RED åpner du hovedmenyen og velger **Manage palette**.
2. I fanen **Nodes** finner du `node-red-contrib-alexa-smart-home` og velger **update to** med det nye versjonsnummeret.
3. Start Node-RED på nytt når du blir bedt om det. Den nye versjonen kjører etter omstarten.

Når Node-RED kobler seg til igjen, viser **Mine enheter** den nye versjonen under **Tillegg**.
