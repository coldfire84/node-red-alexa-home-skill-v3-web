---
title: Alexa saka, ka ierīce neatbild
summary: Pārbaudes secībā – vienai ierīcei vai visām.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Vispirms sašauriniet problēmu.

- **Pārstājušas darboties visas ierīces?** Sāciet ar 1.–3. pārbaudi, kas attiecas uz kontu un Node-RED savienojumu.
- **Viena ierīce?** Sāciet ar 4.–7. pārbaudi, kas attiecas uz šīs ierīces plūsmu.
- **Nekad nav darbojies?** Vēlreiz secīgi izejiet cauri sadaļai [Darba sākšana](/help/start).

## 1. Pārbaudiet, vai mezgls ir savienots {#connected}

Node-RED paskatieties zem jebkura mezgla **alexa-smart-home-v3**. Tur jābūt **connected** ar zaļu punktu. Ja nav, skatiet [Mezgls rāda "disconnected"](/help/troubleshoot/node-disconnected).

## 2. Pārbaudiet, vai komanda sasniedz Node-RED {#debug}

Pēc ierīces mezgla **alexa-smart-home-v3** pievienojiet mezglu **debug**, iestatiet to rādīt visu ziņojumu un veiciet izvietošanu (Deploy). Vēlreiz izrunājiet balss komandu un vērojiet atkļūdošanas sānjoslu.

- Ja ziņojums pienāk, pakalpojums un mezgls darbojas. Pārejiet uz 4. pārbaudi.
- Ja ziņojums nepienāk, pārejiet uz 3. pārbaudi.

## 3. Pārbaudiet, vai konts ir sasaistīts {#linked}

Atveriet Alexa vai Google Home lietotni un pārbaudiet, vai prasme vai pakalpojums joprojām ir sasaistīts. Ja mainījāt paroli vai noņēmāt savienojumus, sasaistiet vēlreiz: [Savienojiet Alexa](/help/start/connect-alexa) vai [Savienojiet Google Home](/help/start/connect-google).

## 4. Pārbaudiet, vai mezgls apstiprina komandu {#acknowledge}

Kad **Auto Acknowledge** ir izslēgts, jūsu plūsmai jāatbild 1 sekundes laikā. Alexa pārtrauc gaidīt pēc aptuveni 1,5 sekundēm un Google pēc 2 sekundēm, un tad saka, ka ierīce neatbild. Ieslēdziet to atpakaļ vai skatiet [komandu apstiprināšana](/help/state/acknowledge).

## 5. Pārbaudiet iestatījumu Ziņot stāvokli {#report-state}

Ja **Ziņot stāvokli** ir ieslēgts, bet jūsu plūsma nekad nesūta stāvokli, Alexa var rādīt, ka ierīce neatbild. Sūtiet stāvokli vai izslēdziet Ziņot stāvokli. Skatiet [stāvokļa ziņošana](/help/state/report-state).

## 6. Pārbaudiet ierīces nosaukumu {#renamed}

Alexa jauno nosaukumu izmanto dažas sekundes pēc saglabāšanas. Pārbaudiet, vai nosaukums, ko sakāt, sakrīt ar nosaukumu lapā **Manas ierīces**, un atjauniniet rutīnas, kurās bija vecais.

## 7. Pārbaudiet savu MQTT brokeri {#local-broker}

Ja jūsu ierīces izmanto MQTT, brokerim jūsu mājas tīklā (piemēram, Mosquitto) jādarbojas. Ja tas nedarbojas, komanda sasniedz Node-RED, bet ne ierīci. Paskatieties zem saviem mezgliem **mqtt in** un **mqtt out**: kamēr brokeris darbojas, tajos redzams **connected**.

## Ja joprojām nedarbojas {#still}

Izlasiet Node-RED žurnālu. Mezgli tajā raksta, ko tie dara, un brīdinājumi pasaka, kas nogāja greizi. Tas redzams terminālī, kurā darbojas Node-RED, vai, ja izmantojat Docker, palaidiet `docker logs -f` ar sava Node-RED konteinera nosaukumu.

Pārbaudiet, vai neesat sasniedzis kādu [ierobežojumu](/help/troubleshoot/limits), pēc tam skatiet [kā lūgt palīdzību](/help/troubleshoot/asking-for-help).
