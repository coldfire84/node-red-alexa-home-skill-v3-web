---
title: Įdiekite Node-RED mazgus
summary: Pridėkite mazgus į Node-RED ir prisijunkite savo paskyra.
order: 4
step: 3
source: 2
contexts: linking
---

## Įdiegimas {#install}

1. Node-RED atidarykite pagrindinį meniu (trys linijos viršuje dešinėje) ir pasirinkite **Manage palette**.
2. Atidarykite skirtuką **Install** ir ieškokite `node-red-contrib-alexa-smart-home`.
3. Pasirinkite **Install**. Mazgai atsiras paletėje, grupėje **alexa**.

![Node-RED paletė: mazgų paieška ir įdiegimas](/static/help/install-nodes.webp)

## Prisijungimas {#sign-in}

1. Nuvilkite mazgą **alexa-smart-home-v3** į darbo sritį ir dukart jį spustelėkite.
2. Šalia **Account** pasirinkite pieštuko mygtuką, kad pridėtumėte paskyrą.
3. Įveskite savo naudotojo vardą [[username]] ir šios svetainės slaptažodį, tada pasirinkite **Add**.
4. Sąraše **Device** pasirinkite savo įrenginį. Jei ką tik jį pridėjote, spustelėkite atnaujinimo mygtuką šalia sąrašo.
5. Pasirinkite **Done**, tada **Deploy**.

![Mazgo paskyros nustatymai su naudotojo vardo ir slaptažodžio laukais](/static/help/account-config.webp)

```tip
**MQTT Hostname** ir **Web API Hostname** palikite tokius, kokie yra. Paskyrą pridedate vieną kartą ir naudojate visuose srautuose.
```

## Patikrinkite, ar pavyko {#check}

Po mazgu matysite žalią tašką ir užrašą **connected**. Jei rodoma **disconnected**, žr. [Mazgas rodo „disconnected“](/help/troubleshoot/node-disconnected).

## Atnaujinimas {#update}

1. Node-RED atidarykite pagrindinį meniu ir pasirinkite **Manage palette**.
2. Skirtuke **Nodes** raskite `node-red-contrib-alexa-smart-home` ir pasirinkite **update to** su naujos versijos numeriu.
3. Kai Node-RED paprašys, paleiskite jį iš naujo. Nauja versija veikia po paleidimo iš naujo.

Kai Node-RED vėl prisijungia, puslapyje **Mano įrenginiai** stulpelyje **Priedas** rodoma nauja versija.
