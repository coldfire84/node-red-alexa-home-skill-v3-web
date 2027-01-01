---
title: "Užraktai, scenos ir medija"
summary: Užrakinkite ir atrakinkite, paleiskite scenas ir valdykite televizorius bei imtuvus.
order: 7
source: 4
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

Komanda yra `Activate`, o `msg.payload` – `"ON"`. Scenos neturi būsenos: būsenos mazgas jų nepaiso.

### Scenos išjungimas {#scene-off}

Pažymėkite **Galima išjungti** skiltyje Veikla / scena, kad scenai būtų galima pasakyti „turn off“, Alexa arba Google. Tada jūsų srautas gauna `Deactivate` su `msg.payload` `"OFF"`. Ką reiškia išjungimas, sprendžia jūsų srautas, pavyzdžiui, grąžinti šviestuvus į buvusią būseną. Tam reikia Node-RED mazgų versijos 0.5.0.

## Užraktai {#locks}

**Įrenginio tipas:** Išmanusis užraktas. **Sąsaja:** Užraktas. Komandos yra `Lock` ir `Unlock`, tas pats tekstas būna ir `msg.payload`. Kaip būseną praneškite `{ "lock": "LOCKED" }` arba `"UNLOCKED"`.

Google užraktams reikia PIN: žr. [kambariai ir PIN kodai](/help/devices/rooms-and-pin). Užraktai pasiekiami ne visose Alexa šalyse.

## Televizoriai ir imtuvai {#media}

**Įrenginio tipas:** Multimedija arba Garsiakalbis. Pasirinkite sąsajas, kurias turi jūsų įrenginys:

| Sąsaja | msg.command | msg.payload |
|---|---|---|
| Įvestis | `SelectInput` | nuo `HDMI1` iki `HDMI4`, `phono`, `audio1`, `audio2`, `chromecast` |
| Kanalas | `ChangeChannel`, `SkipChannels` | numeris arba pavadinimas kaip tekstas: `"101"`, `"BBC 1"`; `SkipChannels` – per kiek kanalų pereiti: `1`, `-1` |
| Atkūrimas | `Play`, `Pause`, `Stop`, `Next` ir kitos | tas pats kaip msg.command |
| Garsiakalbis | `SetVolume`, `AdjustVolume`, `SetMute` | `50`, `10` arba `-10`, `"ON"` arba `"OFF"` |

Įvestis, kanalas, garsumas ir nutildymas veikia su Alexa ir Google. Google kanalus keičia pagal numerį. Atkūrimas veikia tik su Alexa.

Garsiakalbis (paprastas) neturi `SetVolume`. Alexa ir Google jį pagarsina arba patylina žingsniais. Su Node-RED mazgų versija 0.5.0 Google jį gali ir nutildyti.

### Įvestys {#inputs}

| Pasakykite | msg.payload |
|---|---|
| nuo „HDMI 1“ iki „HDMI 4“ | nuo `HDMI1` iki `HDMI4` |
| „Phono“ (Google taip pat „record player“) | `phono` |
| „Aux 1“ (Google taip pat „audio 1“) | `audio1` |
| „Aux 2“ (Google taip pat „audio 2“) | `audio2` |
| „Media player“ (Google taip pat „Chromecast“) | `chromecast` |

Google šiuos pavadinimus gauna tik anglų kalba. Įvestį praneškite kaip būseną su ta pačia reikšme, pavyzdžiui, `{ "input": "HDMI1" }`.
