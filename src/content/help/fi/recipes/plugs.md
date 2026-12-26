---
title: "Pistokkeet ja kytkimet: päälle ja pois"
summary: Ohjaa älypistoketta tai -kytkintä ja pidä sovellukset ajan tasalla, kun joku painaa sen painiketta.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Laitetyyppi:** Älypistoke tai Älykytkin. **Rajapinta:** Virta. Toimii Alexan ja Googlen kanssa. Ota laitteelle käyttöön **Raportoi tila**.

## Mitä voit sanoa {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, turn on [[device]]"
```

## Työnkulku {#flow}

Ylärivi lähettää komennot pistokkeelle. Alarivi kuuntelee pistokkeen omia raportteja, joten kun joku painaa pistokkeen painiketta, myös Alexa ja Google näyttävät uuden tilan. Tätä kutsutaan kaistan ulkopuoliseksi päivitykseksi (out-of-band).

```flow plugs
```

## Tuo se {#import}

1. Valitse **Kopioi työnkulku**, avaa sitten Node-REDissä päävalikko ja valitse **Import**. Liitä työnkulku ja valitse **Import**.
2. Kaksoisnapsauta kutakin **alexa-smart-home-v3**-solmua (ja sen tilasolmua), valitse tilisi ja laitteesi ja valitse sitten **Done**.
3. Valitse MQTT-välittäjäsi molemmissa MQTT-solmuissa. Työnkulku käyttää Tasmota-topicia [[topic]], joka on muodostettu laitteesi nimestä. Jos pistokkeesi käyttää toista topicia, vaihda se funktioon ja **mqtt in** -solmuun.
4. Valitse **Deploy**. Laitteen solmun alla näkyy **connected**.

## Mitä työnkulkuusi saapuu {#messages}

| Sanot | msg.command | msg.payload |
|---|---|---|
| "turn on" | `TurnOn` | `"ON"` |
| "turn off" | `TurnOff` | `"OFF"` |
