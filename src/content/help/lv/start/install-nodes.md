---
title: Instalējiet Node-RED mezglus
summary: Pievienojiet mezglus Node-RED un pierakstieties ar savu kontu.
order: 4
step: 3
source: 3
contexts: linking
---

## Instalēšana {#install}

1. Node-RED atveriet galveno izvēlni (trīs līnijas augšējā labajā stūrī) un izvēlieties **Manage palette**.
2. Atveriet cilni **Install** un meklējiet `node-red-contrib-alexa-smart-home`.
3. Izvēlieties **Install**. Mezgli parādās paletē, grupā **alexa**.

Mezglu versijai 0.5.0 vajadzīgs Node-RED 4.1 vai jaunāks un Node.js 22.9 vai jaunāks.

Tos var instalēt arī no termināļa. Savā Node-RED lietotāja direktorijā (parasti `~/.node-red` vai Node-RED Docker konteinerā `/data`) palaidiet `npm install node-red-contrib-alexa-smart-home`, pēc tam restartējiet Node-RED.

![Node-RED palete: mezglu meklēšana un instalēšana](/static/help/install-nodes.webp)

## Pierakstīšanās {#sign-in}

1. Ievelciet mezglu **alexa-smart-home-v3** darba laukumā un veiciet uz tā dubultklikšķi.
2. Blakus **Account** izvēlieties zīmuļa pogu, lai pievienotu kontu.
3. Ievadiet savu lietotājvārdu [[username]] un šīs vietnes paroli. Izvēlieties **Check account**, lai tos pārbaudītu: tas parāda, cik ierīču ir jūsu kontā. Pēc tam izvēlieties **Add**.
4. Sarakstā **Device** izvēlieties savu ierīci. Ja to tikko pievienojāt, izmantojiet atsvaidzināšanas pogu blakus sarakstam.
5. Izvēlieties **Done**, pēc tam **Deploy**.

![Mezgla konta iestatījumi ar lietotājvārda un paroles laukiem](/static/help/account-config.webp)

```tip
Atstājiet **MQTT Hostname** un **Web API Hostname** nemainītus. Kontu pievienojat vienreiz un izmantojat to visās plūsmās.
```

```warning
Aizsargājiet Node-RED redaktoru ar paroli, kā aprakstīts [Securing Node-RED](https://nodered.org/docs/user-guide/runtime/securing-node-red), un nepāradresējiet tā portu (1880) no interneta. Ikviens, kurš var atvērt redaktoru, var vadīt jūsu ierīces.
```

## Pārbaudiet, vai izdevās {#check}

Zem mezgla redzams zaļš punkts un **connected**. Ja tur rakstīts **disconnected**, skatiet [Mezgls rāda "disconnected"](/help/troubleshoot/node-disconnected).

## Atjaunināšana {#update}

1. Node-RED atveriet galveno izvēlni un izvēlieties **Manage palette**.
2. Cilnē **Nodes** atrodiet `node-red-contrib-alexa-smart-home` un izvēlieties **update to** ar jaunās versijas numuru.
3. Restartējiet Node-RED, kad tas to lūdz. Jaunā versija darbojas pēc restartēšanas.

Kad Node-RED atkal savienojas, lapā **Manas ierīces** kolonnā **Papildinājums** redzama jaunā versija.
