---
title: "Stik og kontakter: tænd og sluk"
summary: Styr et smartstik eller en smartkontakt, og hold appene opdateret, når nogen trykker på dens knap.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Enhedstype:** Smartstik/stikkontakt eller Smartkontakt. **Grænseflade:** Tænd/sluk. Virker med Alexa og Google. Slå **Rapportér status** til for enheden.

## Det kan du sige {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, tænd for [[device]]"
```

## Flowet {#flow}

Den øverste række sender kommandoer til stikket. Den nederste række lytter til stikkets egne meldinger, så når nogen trykker på knappen på stikket, viser Alexa og Google også den nye status. Det kaldes en out-of-band-opdatering.

```flow plugs
```

## Importér det {#import}

1. Vælg **Kopiér flow**, åbn derefter hovedmenuen i Node-RED, og vælg **Import**. Indsæt, og vælg **Import**.
2. Dobbeltklik på hver **alexa-smart-home-v3**-node (og dens status-node), vælg din konto og din enhed, og vælg derefter **Done**.
3. Vælg din MQTT-broker i begge MQTT-noder. Flowet bruger Tasmota-topic [[topic]], som er dannet ud fra din enheds navn. Hvis dit stik bruger et andet topic, så ret det i funktionen og i **mqtt in**-noden.
4. Vælg **Deploy**. Under enhedens node ser du **connected**.

## Det, der kommer frem i dit flow {#messages}

| Du siger | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
