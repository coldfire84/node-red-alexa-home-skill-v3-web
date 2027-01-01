---
title: "Gaismas: ieslēgt, izslēgt un spilgtums"
summary: Ieslēdziet un izslēdziet gaismu, iestatiet tās spilgtumu un rādiet tās stāvokli Alexa un Google lietotnēs.
order: 1
source: 4
related: recipes/colour-lights, state/report-state, devices/types
device: BrightnessController
---

**Ierīces veids:** Gaisma/ spuldze. **Saskarnes:** Barošana, Spilgtums. Darbojas ar Alexa un Google. Ierīcei ieslēdziet **Ziņot stāvokli**.

## Ko varat teikt {#say}

```say
"Alexa, turn on [[device]]"
"Hey Google, set [[device]] to 40 percent"
"Alexa, dim [[device]]"
```

## Plūsma {#flow}

Funkcija pārvērš katru komandu par ziņojumu gaismai ar Tasmota programmaparatūru un sūta to caur MQTT. Citam gaismas veidam nomainiet funkciju vai aizstājiet to un MQTT mezglu ar jūsu gaismas mezgliem.

```flow lights
```

## Importējiet {#import}

1. Izvēlieties **Kopēt plūsmu**, pēc tam Node-RED atveriet galveno izvēlni un izvēlieties **Import**. Ielīmējiet un izvēlieties **Import**.
2. Veiciet dubultklikšķi uz katra mezgla **alexa-smart-home-v3** (un tā stāvokļa mezgla), izvēlieties savu kontu un ierīci, pēc tam izvēlieties **Done**.
3. Veiciet dubultklikšķi uz **Send to the light** un izvēlieties savu MQTT brokeri. Funkcija sūta uz Tasmota tēmu [[topic]], kas veidota no jūsu ierīces nosaukuma. Ja jūsu gaisma izmanto citu tēmu, nomainiet to funkcijā.
4. Izvēlieties **Deploy**. Zem ierīces mezgla redzams **connected**.

## Kas nonāk jūsu plūsmā {#messages}

| Jūs sakāt | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
| "set to 40 percent" | `SetBrightness` | `40` |
| "brighter", "dim" (tikai Alexa) | `AdjustBrightness` | `25` vai `-25` |

Katrā ziņojumā ir arī `msg.name` (ierīces nosaukums) un `msg.acknowledge`. Skatiet [katras saskarnes ziņojumi](/help/reference/messages).

## Gaismas stāvokļa rādīšana {#state}

Plūsma katru komandu sūta arī stāvokļa mezglam, tāpēc Alexa un Google lietotnes rāda, vai gaisma ir ieslēgta vai izslēgta un kādu spilgtumu iestatījāt. Komandām "brighter" un "dim" stāvokļa mezgls pieskaita izmaiņu pēdējam spilgtumam, ko tas ziņoja. Ar Node-RED mezglu versiju 0.6.0 tas saglabā šo spilgtumu, kad veicat izvietošanu, un pēc Node-RED startēšanas, tiklīdz tam ir ierīču saraksts, tas izmanto pēdējo spilgtumu, kas ir pakalpojumā. Kad varat, ziņojiet gaismas patieso spilgtumu no savas plūsmas (skatiet [stāvokļa ziņošana](/help/state/report-state)).
