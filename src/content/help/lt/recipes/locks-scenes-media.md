---
title: "Užraktai, scenos ir medija"
summary: Užrakinkite ir atrakinkite, paleiskite scenas ir valdykite televizorius bei imtuvus.
order: 7
source: 1
related: devices/rooms-and-pin, devices/types, reference/messages
---

## Scenos {#scenes}

**Įrenginio tipas:** Veikla / scena. **Sąsaja:** Scena. Viena frazė vienu metu paleidžia kelis dalykus.

```say
"Alexa, turn on Movie Night"
"Hey Google, activate Movie Night"
```

```flow scenes
```

Komanda yra `Activate`, o `msg.payload` – `"ON"`. Scenos neturi būsenos: nejunkite jų prie būsenos mazgo.

## Užraktai {#locks}

**Įrenginio tipas:** Išmanusis užraktas. **Sąsaja:** Užraktas. Komandos yra `Lock` ir `Unlock`, tas pats tekstas būna ir `msg.payload`. Kaip būseną praneškite `{ "lock": "LOCKED" }` arba `"UNLOCKED"`.

Google užraktams reikia PIN: žr. [kambariai ir PIN kodai](/help/devices/rooms-and-pin). Užraktai pasiekiami ne visose Alexa šalyse.

## Televizoriai ir imtuvai {#media}

**Įrenginio tipas:** Multimedija arba Garsiakalbis. Pasirinkite sąsajas, kurias turi jūsų įrenginys:

| Sąsaja | msg.command | msg.payload |
|---|---|---|
| Įvestis | `SelectInput` | nuo `HDMI1` iki `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanalas | `ChangeChannel` | numeris arba pavadinimas kaip tekstas: `"101"`, `"BBC 1"` |
| Atkūrimas | `Play`, `Pause`, `Stop`, `Next` ir kitos | tas pats kaip msg.command |
| Garsiakalbis | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` arba `-10`, `"ON"` arba `"OFF"` |

Įvestis, kanalas, atkūrimas ir nutildymas veikia tik su Alexa; Google gali nustatyti ir keisti garsumą.
