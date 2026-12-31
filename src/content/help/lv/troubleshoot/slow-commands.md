---
title: Komandas ir lēnas vai neizdodas
summary: Ko rāda sadaļa „Darbības” lapā „Mans konts” un ko mainīt.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

Lapā **Mans konts** ir sadaļa **Darbības** ar jūsu pēdējām 20 komandām un to, kur paiet laiks vidējai komandai. Uz komandām jāatbild 1 sekundes laikā. Alexa pārtrauc gaidīt pēc aptuveni 1,5 sekundēm, bet Google Home pēc 2 sekundēm, tāpēc lēnai un neizdevušās atbildei bieži ir viens un tas pats cēlonis.

## Kur paiet laiks {#parts}

Komanda iziet cauri trim daļām:

- **Alexa pārraide:** Alexa prasme nodod komandu šim pakalpojumam. Tā ir aplēse, un Google Home pārraides nav.
- **Šis pakalpojums:** komandas nodošana uz Node-RED un atbildes nosūtīšana atpakaļ.
- **Jūsu Node-RED un ierīce:** no brīža, kad komanda atstāj šo pakalpojumu, līdz jūsu plūsmas atbildei. Šajā daļā ietilpst jūsu interneta savienojums, jūsu plūsma un ierīce.

## Kad lielākā daļa laika paiet Node-RED {#node-red}

Tā parasti ir.

1. **Auto Acknowledge:** ja tas ir ieslēgts, mezgls atbild, tiklīdz komanda pienāk. Ja tas ir izslēgts, atbilde gaida jūsu plūsmu. Skatiet [komandu apstiprināšana](/help/state/acknowledge).
2. **Lēni soļi plūsmā:** plūsma, kas pirms atbildes gaida ierīci vai izsauc citu pakalpojumu, šo laiku pievieno katrai komandai. Vispirms atbildiet, pēc tam veiciet lēno daļu.
3. **Savienojums:** Node-RED, kas darbojas noslogotā vai nestabilā savienojumā vai datorā, kas pāriet miega režīmā, atbild par vēlu. Bieži sastopams piemērs ir Raspberry Pi caur Wi-Fi ar ieslēgtu enerģijas taupīšanu.

## Rezultāti sarakstā {#results}

- **Nav atbildes laikā:** mezgls neatbildēja, pirms Alexa vai Google Home pārtrauca gaidīt. Pārbaudiet, vai mezgls rāda connected un vai jūsu plūsma atbild.
- **Atbilde par vēlu:** atbilde pienāca pēc tam, kad Alexa bija pārtraukusi gaidīt. Alexa jau bija pateikusi, ka ierīce nereaģē.
- **Node-RED bezsaistē:** kad komanda pienāca, Node-RED nebija savienots, tāpēc pakalpojums atbildēja uzreiz. Skatiet [Mezgls rāda "disconnected"](/help/troubleshoot/node-disconnected).
- **Nevienam bridge nav šīs ierīces:** Node-RED ir tiešsaistē, bet nevienam no jūsu bridge nav mezgla šai ierīcei, tāpēc pakalpojums atbildēja uzreiz. Pievienojiet tai mezglu Node-RED vai izdzēsiet ierīci lapā **Manas ierīces**.
- **Node-RED neatbild:** vairākas komandas pēc kārtas palika bez atbildes, tāpēc pakalpojums dažas minūtes atbild uzreiz. Tas mēģina vēlreiz reizi minūtē.
- **Ierīce nav atrasta:** Alexa vai Google Home pieprasīja ierīci, kuras vairs nav lapā **Manas ierīces**. Pakalpojums tām paziņo, ka tā ir izdzēsta. Ja Alexa to joprojām rāda, palūdziet Alexa atrast ierīces.
- **Node-RED kļūda:** jūsu plūsma atbildēja, ka komanda neizdevās.

## Cik ilgi to glabā {#history}

Dienas skaitļi tiek glabāti 30 dienas. Pēdējās 20 komandas tiek glabātas tikai atmiņā un tiek notīrītas, kad pakalpojums tiek restartēts. Skatiet [privātuma politiku](/privacy#account-history).
