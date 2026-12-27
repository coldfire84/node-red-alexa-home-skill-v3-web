---
title: "Kištukai ir jungikliai: įjungti ir išjungti"
summary: Valdykite išmanųjį kištuką ar jungiklį ir išlaikykite teisingą būseną programėlėse, kai kas nors paspaudžia jo mygtuką.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Įrenginio tipas:** Išmanusis kištukas / lizdas arba Išmanusis jungiklis. **Sąsaja:** Maitinimas. Veikia su Alexa ir Google. Įrenginiui įjunkite **Pranešti būseną**.

## Ką galite pasakyti {#say}

```say
"Alexa, turn off [[device]]"
"Hey Google, turn on [[device]]"
```

## Srautas {#flow}

Viršutinė eilė siunčia komandas kištukui. Apatinė eilė klausosi paties kištuko pranešimų, todėl kai kas nors paspaudžia mygtuką ant kištuko, naują būseną parodo ir Alexa bei Google. Tai vadinama atnaujinimu ne per komandą (out-of-band).

```flow plugs
```

## Importuokite {#import}

1. Pasirinkite **Kopijuoti srautą**, tada Node-RED atidarykite pagrindinį meniu ir pasirinkite **Import**. Įklijuokite ir pasirinkite **Import**.
2. Dukart spustelėkite kiekvieną mazgą **alexa-smart-home-v3** (ir jo būsenos mazgą), pasirinkite savo paskyrą ir įrenginį, tada pasirinkite **Done**.
3. Abiejuose MQTT mazguose pasirinkite savo MQTT tarpininką. Srautas naudoja Tasmota temą [[topic]], sudarytą iš jūsų įrenginio pavadinimo. Jei jūsų kištukas naudoja kitą temą, pakeiskite ją funkcijoje ir mazge **mqtt in**.
4. Pasirinkite **Deploy**. Po įrenginio mazgu matysite **connected**.

## Kas atkeliauja į jūsų srautą {#messages}

| Jūs sakote | msg.command | msg.payload |
|---|---|---|
| „turn on“ | `TurnOn` | `"ON"` |
| „turn off“ | `TurnOff` | `"OFF"` |
