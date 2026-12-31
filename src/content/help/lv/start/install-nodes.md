---
title: Instalējiet Node-RED mezglus
summary: Pievienojiet mezglus Node-RED un pierakstieties ar savu kontu.
order: 4
step: 3
source: 2
contexts: linking
---

## Instalēšana {#install}

1. Node-RED atveriet galveno izvēlni (trīs līnijas augšējā labajā stūrī) un izvēlieties **Manage palette**.
2. Atveriet cilni **Install** un meklējiet `node-red-contrib-alexa-smart-home`.
3. Izvēlieties **Install**. Mezgli parādās paletē, grupā **alexa**.

![Node-RED palete: mezglu meklēšana un instalēšana](/static/help/install-nodes.webp)

## Pierakstīšanās {#sign-in}

1. Ievelciet mezglu **alexa-smart-home-v3** darba laukumā un veiciet uz tā dubultklikšķi.
2. Blakus **Account** izvēlieties zīmuļa pogu, lai pievienotu kontu.
3. Ievadiet savu lietotājvārdu [[username]] un šīs vietnes paroli, pēc tam izvēlieties **Add**.
4. Sarakstā **Device** izvēlieties savu ierīci. Ja to tikko pievienojāt, izmantojiet atsvaidzināšanas pogu blakus sarakstam.
5. Izvēlieties **Done**, pēc tam **Deploy**.

![Mezgla konta iestatījumi ar lietotājvārda un paroles laukiem](/static/help/account-config.webp)

```tip
Atstājiet **MQTT Hostname** un **Web API Hostname** nemainītus. Kontu pievienojat vienreiz un izmantojat to visās plūsmās.
```

## Pārbaudiet, vai izdevās {#check}

Zem mezgla redzams zaļš punkts un **connected**. Ja tur rakstīts **disconnected**, skatiet [Mezgls rāda "disconnected"](/help/troubleshoot/node-disconnected).

## Atjaunināšana {#update}

1. Node-RED atveriet galveno izvēlni un izvēlieties **Manage palette**.
2. Cilnē **Nodes** atrodiet `node-red-contrib-alexa-smart-home` un izvēlieties **update to** ar jaunās versijas numuru.
3. Restartējiet Node-RED, kad tas to lūdz. Jaunā versija darbojas pēc restartēšanas.

Kad Node-RED atkal savienojas, lapā **Manas ierīces** kolonnā **Papildinājums** redzama jaunā versija.
