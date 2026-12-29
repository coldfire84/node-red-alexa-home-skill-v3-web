---
title: Zigbee2MQTT
summary: Naudokite Alexa ir Google Home su Zigbee įrenginiais, kuriuos valdote per Zigbee2MQTT, pasitelkdami Node-RED MQTT mazgus.
order: 2
source: 1
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) kiekvieną Zigbee įrenginį perkelia į jūsų namų MQTT tarpininką. Node-RED jungiasi prie to paties tarpininko, todėl srautas gali balso komandą paversti Zigbee2MQTT pranešimu, o įrenginio atnaujinimus paversti būsena Alexa ir Google programėlėms.

```note
Zigbee2MQTT ir jūsų įrenginiai bendrauja tik su jūsų pačių tarpininku. Node-RED mazgai yra vienintelė dalis, kuri jungiasi prie šios paslaugos.
```

## Ko jums reikia {#need}

- Veikiantis Zigbee2MQTT, prijungtas prie tarpininko jūsų namų tinkle (kaip parengti tarpininką, žr. [MQTT įrenginiai ir Tasmota](/help/guides/mqtt-tasmota)).
- Šios paslaugos mazgai Node-RED: žr. [Įdiekite Node-RED mazgus](/help/start/install-nodes).
- Įrenginys čia kiekvienam Zigbee įrenginiui, kurį norite valdyti, su pavadinimu, kurį sakysite. Šiame vadove naudojamas Šviestuvas / lemputė su maitinimu ir ryškumu.

## Kaip veikia srautas {#shape}

```diagram
voice | Jūs sakote | „Alexa, set [[device]] to 40 percent“
workflow | Jūsų įrenginio mazgas | Siunčia msg.command SetBrightness ir msg.payload 40
gear | Funkcija | Sudaro Zigbee2MQTT pranešimą
broker | mqtt out | Paskelbia jį temoje `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Nustato šviestuvą, tada praneša jo naują būseną
```

Apatinė srauto eilė klausosi paties šviestuvo temos. Kai tik Zigbee2MQTT praneša apie šviestuvą, taip pat ir tada, kai kas nors pasinaudoja jo jungikliu, srautas nusiunčia naują būseną būsenos mazgui.

## Mazgai {#nodes}

- **alexa-smart-home-v3**: gauna jūsų įrenginio komandas.
- **function** (Command to Zigbee2MQTT): kiekvieną komandą paverčia JSON pranešimu temai `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: paskelbia jį jūsų tarpininke.
- **mqtt in**: klausosi šviestuvo temos; išvestis nustatyta kaip išanalizuotas JSON objektas.
- **function** (State from Zigbee2MQTT): pranešimą paverčia `power` ir `brightness`.
- **alexa-smart-home-v3-state**: siunčia tą būseną į Alexa ir Google.

## Srautas {#flow}

```flow zigbee2mqtt
```

## Importuokite {#import}

1. Pasirinkite **Kopijuoti srautą**, tada Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**. Įklijuokite ir pasirinkite **Import**.
2. Dukart spustelėkite kiekvieną mazgą **alexa-smart-home-v3** (ir jo būsenos mazgą), pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
3. Abiejuose MQTT mazguose pasirinkite savo tarpininką. Srautas naudoja temą [[topic]], sudarytą iš jūsų įrenginio pavadinimo. Zigbee2MQTT vietoj jos naudoja įrenginio draugišką pavadinimą (friendly name). Jei šie du pavadinimai skiriasi, pakeiskite pavadinimą pirmojoje funkcijoje ir mazge **mqtt in**.
4. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Išbandykite {#example}

Pasakykite „Alexa, set [[device]] to 40 percent“.

1. Įrenginio mazgas siunčia `msg.command` `SetBrightness` su `msg.payload` `40`.
2. Funkcija tai siunčia į temą `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT nustato šviestuvą ir paskelbia jo būseną temoje `zigbee2mqtt/[[topic]]`, pavyzdžiui, `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Antroji funkcija būsenos mazgui siunčia `{ "power": "ON", "brightness": 40 }`, o Alexa ir Google programėlės rodo, kad šviestuvas įjungtas 40 %.

```check
Atidarykite derinimo šoninę juostą ir po mazgo **mqtt in** pridėkite mazgą **debug**. Ten matysite kiekvieną šviestuvo pokytį. Jei niekas neatkeliauja, patikrinkite draugišką pavadinimą ir ar abu MQTT mazgai naudoja tą patį tarpininką kaip Zigbee2MQTT.
```

## Kiti Zigbee įrenginiai {#other}

Tas pats srautas tinka kištukams, jutikliams ir žaliuzėms, jei pakeisite abi funkcijas. Zigbee2MQTT kiekvieno įrenginio savybes pateikia jo puslapyje Zigbee2MQTT sąsajoje, skiltyje **Exposes**. Pavadinimus, kuriuos priima būsenos mazgas, rasite [būsenos pranešimuose](/help/reference/state-messages).
