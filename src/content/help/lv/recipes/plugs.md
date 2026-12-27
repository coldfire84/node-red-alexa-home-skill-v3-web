---
title: "Kontaktdakšas un slēdži: ieslēgt un izslēgt"
summary: Vadiet viedo kontaktdakšu vai slēdzi un uzturiet lietotnēs pareizu stāvokli, kad kāds nospiež tās pogu.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Ierīces veids:** Viedā kontaktdakša/ rozete vai Viedais slēdzis. **Saskarne:** Barošana. Darbojas ar Alexa un Google. Ierīcei ieslēdziet **Ziņot stāvokli**.

## Ko varat teikt {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, turn on [[device]]"
```

## Plūsma {#flow}

Augšējā rinda sūta komandas kontaktdakšai. Apakšējā rinda klausās pašas kontaktdakšas ziņojumus, tāpēc, kad kāds nospiež pogu uz kontaktdakšas, jauno stāvokli parāda arī Alexa un Google. To sauc par ārpusjoslas (out-of-band) atjauninājumu.

```flow plugs
```

## Importējiet {#import}

1. Izvēlieties **Kopēt plūsmu**, pēc tam Node-RED atveriet galveno izvēlni un izvēlieties **Import**. Ielīmējiet un izvēlieties **Import**.
2. Veiciet dubultklikšķi uz katra mezgla **alexa-smart-home-v3** (un tā stāvokļa mezgla), izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
3. Abos MQTT mezglos izvēlieties savu MQTT brokeri. Plūsma izmanto Tasmota tēmu [[topic]], kas veidota no jūsu ierīces nosaukuma. Ja jūsu kontaktdakša izmanto citu tēmu, nomainiet to funkcijā un mezglā **mqtt in**.
4. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Kas nonāk jūsu plūsmā {#messages}

| Jūs sakāt | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
