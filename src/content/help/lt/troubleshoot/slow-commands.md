---
title: Komandos lėtos arba nepavyksta
summary: Ką rodo skiltis „Veikla“ puslapyje „Mano paskyra“ ir ką pakeisti.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

Puslapyje **Mano paskyra** yra skiltis **Veikla** su paskutinėmis 20 jūsų komandų ir laiku, kurį užtrunka vidutinė komanda kiekvienoje dalyje. Į komandas reikėtų atsakyti per 1 sekundę. Alexa nustoja laukti maždaug po 1,5 sekundės, o Google Home po 2 sekundžių, todėl lėtas ir nepavykęs atsakymas dažnai turi tą pačią priežastį.

## Kur sugaištamas laikas {#parts}

Komanda keliauja per tris dalis:

- **Alexa perdavimas:** Alexa įgūdis perduoda komandą šiai paslaugai. Tai apytikslis įvertis, o Google Home perdavimo neturi.
- **Ši paslauga:** komandos perdavimas į Node-RED ir atsakymo grąžinimas.
- **Jūsų Node-RED ir įrenginys:** nuo tada, kai komanda palieka šią paslaugą, iki jūsų srauto atsakymo. Į šią dalį įeina jūsų interneto ryšys, jūsų srautas ir įrenginys.

## Kai daugiausia laiko užtrunka Node-RED {#node-red}

Taip būna dažniausiai.

1. **Auto Acknowledge:** kai jis įjungtas, mazgas atsako vos gavęs komandą. Kai išjungtas, atsakymas laukia jūsų srauto. Žr. [komandų patvirtinimas](/help/state/acknowledge).
2. **Lėti srauto žingsniai:** srautas, kuris prieš atsakydamas laukia įrenginio arba kreipiasi į kitą paslaugą, šį laiką prideda prie kiekvienos komandos. Pirmiausia atsakykite, tada atlikite lėtąją dalį.
3. **Ryšys:** Node-RED, veikiantis apkrautu ar nepatikimu ryšiu arba kompiuteryje, kuris užmiega, atsako per vėlai. Dažnas pavyzdys yra Raspberry Pi per Wi-Fi su įjungtu energijos taupymu.

## Rezultatai sąraše {#results}

- **Laiku neatsakyta:** mazgas neatsakė, kol Alexa ar Google Home dar laukė. Patikrinkite, ar mazgas rodo connected ir ar jūsų srautas atsako.
- **Atsakyta per vėlai:** atsakymas atėjo, kai Alexa jau nebelaukė. Alexa jau buvo pasakiusi, kad įrenginys neatsako.
- **Node-RED atsijungęs:** kai komanda atėjo, Node-RED nebuvo prisijungęs, todėl paslauga atsakė iš karto. Žr. [Mazgas rodo „disconnected“](/help/troubleshoot/node-disconnected).
- **Nė vienas bridge'as neturi šio įrenginio:** Node-RED prisijungęs, bet nė vienas jūsų bridge'as neturi šio įrenginio mazgo, todėl paslauga atsakė iš karto. Pridėkite jam mazgą Node-RED arba ištrinkite įrenginį puslapyje **Mano įrenginiai**.
- **Node-RED neatsako:** kelios komandos iš eilės liko be atsakymo, todėl kelias minutes paslauga atsako iš karto. Ji bando dar kartą kartą per minutę.
- **Įrenginys nerastas:** Alexa ar Google Home paprašė įrenginio, kurio puslapyje **Mano įrenginiai** nebėra. Paslauga joms praneša, kad jis ištrintas. Jei Alexa jį vis dar rodo, paprašykite Alexa aptikti įrenginius.
- **Node-RED klaida:** jūsų srautas atsakė, kad komanda nepavyko.

## Kiek laiko saugoma {#history}

Dienos skaičiai saugomi 30 dienų. Paskutinės 20 komandų laikomos tik atmintyje ir išvalomos, kai paslauga paleidžiama iš naujo. Žr. [privatumo politiką](/privacy#account-history).
