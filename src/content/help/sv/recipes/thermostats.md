---
title: "Termostater: temperatur och läge"
summary: Ställ in en måltemperatur och ett läge, och visa rumstemperaturen.
order: 4
source: 4
related: devices/types, state/report-state, reference/state-messages
---

**Enhetstyp:** Termostat/klimatanläggning. **Gränssnitt:** Termostat. På en ny enhet markeras Temperatursensor tillsammans med den, så att rumstemperaturen rapporteras; avmarkera den om din termostat saknar sensor. Lägg till Luftfuktighet för att även rapportera luftfuktigheten; Google visar båda. Välj de lägen som din värme har; Värme eller Kyla krävs. Slå på **Rapportera status**. En termostat har en måltemperatur: termostater med separata måltemperaturer för värme och kyla stöds inte.

Google visar luftfuktigheten bara medan termostaten rapporterar sitt läge, sin måltemperatur och rumstemperaturen.

```warning
En Fahrenheit-termostat som används med Google kräver version 0.6.0 av Node-RED-noderna, som märker Googles kommandon med enhetens skala.
```

## Det du kan säga {#say}

```say
"Alexa, set [[device|Hall Thermostat]] to 21 degrees"
"Alexa, raise the temperature on [[device|Hall Thermostat]]"
"Hey Google, ställ in [[device|Hall Thermostat]] på värme"
```

## Flödet {#flow}

Funktionen håller reda på måltemperaturen och läget, rapporterar dem som status och skickar dem till debug-noden: byt ut den mot noderna för din värme. Den nedre raden rapporterar rumstemperaturen från en Tasmota-sensor.

```flow thermostats
```

## Importera det {#import}

1. Välj **Kopiera flöde**, öppna sedan huvudmenyn i Node-RED och välj **Import**. Klistra in och välj **Import**.
2. Dubbelklicka på varje **alexa-smart-home-v3**-nod (och dess statusnod), välj ditt konto och din enhet och välj sedan **Done**.
3. Välj din MQTT-broker i **tele/hall-sensor/SENSOR** och byt nodens topic mot din sensors topic.
4. Välj **Deploy**. Under enhetens nod ser du **connected**.

## Det som kommer fram i ditt flöde {#messages}

| Du säger | msg.command | msg.payload |
|---|---|---|
| "set to 21 degrees" | `SetTargetTemperature` | `21` |
| "raise the temperature" (endast Alexa) | `AdjustTargetTemperature` | `1` eller `-1` |
| "set to heat" | `SetThermostatMode` | `HEAT`, `COOL`, `AUTO`, `ECO`, `OFF` eller `ON` (endast Google) |

Temperaturer kommer fram i enhetens egen skala, både från Alexa och från Google, med `msg.temperatureScale` satt till `CELSIUS` eller `FAHRENHEIT`. Tjänsten räknar om en begäran i den andra skalan, till närmaste halva grad Celsius eller hela grad Fahrenheit. En temperatur utanför det intervall som angetts för enheten avvisas innan den når ditt flöde. En ändring kontrolleras också när tjänsten väl känner till måltemperaturen, så rapportera den från ditt flöde.

## Läget On {#on}

On är ett läge i Google. När Google sätter en termostat på on får ditt flöde `SetThermostatMode` med `ON`. Google menar "gå tillbaka till läget från innan den stängdes av". Statusnoden accepterar inte `ON` som `thermostatMode`, så rapportera det inte. Ställ tillbaka din värme till dess senaste läge och rapportera det läget, till exempel `HEAT`. Flödet ovan gör det.
