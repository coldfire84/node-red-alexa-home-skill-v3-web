---
title: "Kontakter och strömbrytare: på och av"
summary: Styr en smart kontakt eller strömbrytare, och håll apparna rätt när någon trycker på dess knapp.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Enhetstyp:** Smart kontakt/uttag eller Smart strömbrytare. **Gränssnitt:** Ström. Fungerar med Alexa och Google. Slå på **Rapportera status** för enheten.

## Det du kan säga {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, slå på [[device]]"
```

## Flödet {#flow}

Den övre raden skickar kommandon till kontakten. Den nedre raden lyssnar på kontaktens egna rapporter, så att Alexa och Google också visar den nya statusen när någon trycker på knappen på kontakten. Det kallas en out-of-band-uppdatering.

```flow plugs
```

## Importera det {#import}

1. Välj **Kopiera flöde**, öppna sedan huvudmenyn i Node-RED och välj **Import**. Klistra in och välj **Import**.
2. Dubbelklicka på varje **alexa-smart-home-v3**-nod (och dess statusnod), välj ditt konto och din enhet och välj sedan **Done**.
3. Välj din MQTT-broker i båda MQTT-noderna. Flödet använder Tasmota-topicet [[topic]], som bildas av enhetens namn. Om din kontakt använder ett annat topic, ändra det i funktionen och i **mqtt in**-noden.
4. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Det som kommer fram i ditt flöde {#messages}

| Du säger | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
