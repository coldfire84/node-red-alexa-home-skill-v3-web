---
title: Alexa sako, kad įrenginys neatsako
summary: Patikros eilės tvarka – vienam įrenginiui arba visiems.
order: 1
source: 4
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Pirmiausia susiaurinkite problemą.

- **Nustojo veikti visi įrenginiai?** Pradėkite nuo 1–3 patikrų, skirtų paskyrai ir Node-RED ryšiui.
- **Vienas įrenginys?** Pradėkite nuo 4–7 patikrų, skirtų to įrenginio srautui.
- **Niekada neveikė?** Dar kartą nuosekliai pereikite [Pirmuosius žingsnius](/help/start).

## 1. Patikrinkite, ar mazgas prijungtas {#connected}

Node-RED pažiūrėkite po bet kuriuo mazgu **alexa-smart-home-v3**. Ten turi būti užrašas **connected** su žaliu tašku. Jei ne, žr. [Mazgas rodo „disconnected“](/help/troubleshoot/node-disconnected).

## 2. Patikrinkite, ar komanda pasiekia Node-RED {#debug}

Po įrenginio mazgo **alexa-smart-home-v3** pridėkite mazgą **debug**, nustatykite jį rodyti visą pranešimą ir atlikite diegimą (Deploy). Dar kartą ištarkite balso komandą ir stebėkite derinimo šoninę juostą.

- Jei pranešimas atkeliauja, paslauga ir mazgas veikia. Pereikite prie 4 patikros.
- Jei pranešimas neatkeliauja, pereikite prie 3 patikros.

## 3. Patikrinkite, ar paskyra susieta {#linked}

Atidarykite Alexa ar Google Home programėlę ir patikrinkite, ar įgūdis ar paslauga vis dar susieti. Jei pakeitėte slaptažodį ar pašalinote ryšius, susiekite iš naujo: [Prijunkite Alexa](/help/start/connect-alexa) arba [Prijunkite Google Home](/help/start/connect-google).

## 4. Patikrinkite, ar mazgas patvirtina komandą {#acknowledge}

Kai **Auto Acknowledge** išjungtas, jūsų srautas turi atsakyti per 1 sekundę. Alexa nustoja laukti maždaug po 1,5 sekundės, o Google po 2 sekundžių, ir tada sako, kad įrenginys neatsako. Vėl jį įjunkite arba žr. [komandų patvirtinimas](/help/state/acknowledge).

## 5. Patikrinkite nustatymą Pranešti būseną {#report-state}

Jei **Pranešti būseną** įjungta, bet jūsų srautas niekada nesiunčia būsenos, Alexa gali rodyti, kad įrenginys neatsako. Siųskite būseną arba išjunkite Pranešti būseną. Žr. [būsenos pranešimai](/help/state/report-state).

## 6. Patikrinkite įrenginio pavadinimą {#renamed}

Alexa naują pavadinimą naudoja praėjus kelioms sekundėms po išsaugojimo. Patikrinkite, ar jūsų sakomas pavadinimas sutampa su pavadinimu puslapyje **Mano įrenginiai**, ir atnaujinkite rutinas, kuriose buvo senasis.

## 7. Patikrinkite savo MQTT tarpininką {#local-broker}

Jei jūsų įrenginiai naudoja MQTT, jūsų namų tinkle esantis tarpininkas (pavyzdžiui, Mosquitto) turi veikti. Jei jis neveikia, komanda pasiekia Node-RED, bet ne įrenginį. Pažiūrėkite po savo mazgais **mqtt in** ir **mqtt out**: kol tarpininkas veikia, juose rodoma **connected**.

## Jei vis dar neveikia {#still}

Perskaitykite Node-RED žurnalą. Mazgai jame rašo, ką daro, o įspėjimai nurodo, kas nepavyko. Jis rodomas terminale, kuriame veikia Node-RED, o naudodami Docker paleiskite `docker logs -f` su savo Node-RED konteinerio pavadinimu.

Patikrinkite, ar nepasiekėte [apribojimo](/help/troubleshoot/limits), tada žr. [kaip paprašyti pagalbos](/help/troubleshoot/asking-for-help).
