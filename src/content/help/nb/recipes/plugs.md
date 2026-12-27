---
title: "Plugger og brytere: på og av"
summary: Styr en smartplugg eller smartbryter, og hold appene oppdatert når noen trykker på knappen.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Enhetstype:** Smartplugg/stikkontakt eller Smartbryter. **Grensesnitt:** Strøm. Fungerer med Alexa og Google. Slå på **Rapporter status** for enheten.

## Dette kan du si {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, slå på [[device]]"
```

## Flyten {#flow}

Den øverste raden sender kommandoer til pluggen. Den nederste raden lytter på pluggens egne rapporter, så når noen trykker på knappen på pluggen, viser Alexa og Google også den nye statusen. Dette kalles en out-of-band-oppdatering.

```flow plugs
```

## Importer den {#import}

1. Velg **Kopier flyt**, åpne deretter hovedmenyen i Node-RED og velg **Import**. Lim inn og velg **Import**.
2. Dobbeltklikk på hver **alexa-smart-home-v3**-node (og statusnoden), velg kontoen din og enheten din, og velg deretter **Done**.
3. Velg MQTT-brokeren din i begge MQTT-nodene. Flyten bruker Tasmota-topic [[topic]], laget av navnet på enheten din. Hvis pluggen bruker et annet topic, endrer du det i funksjonen og i **mqtt in**-noden.
4. Velg **Deploy**. Under noden for enheten ser du **connected**.

## Dette kommer fram i flyten din {#messages}

| Du sier | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
