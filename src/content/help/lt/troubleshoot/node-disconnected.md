---
title: Mazgas rodo „disconnected“
summary: Kai Node-RED negali prisijungti prie paslaugos.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED mazgai prie paslaugos jungiasi jūsų naudotojo vardu ir slaptažodžiu, šifruotu ryšiu.

1. **Ar paskyra patvirtinta?** Mazgai negali prisijungti, kol jūsų el. pašto adresas nepatvirtintas.
2. **Naudotojo vardas ir slaptažodis:** dukart spustelėkite mazgą, pieštuko mygtuku atidarykite savo paskyrą ir pasirinkite **Check account**. Bus parodyta, ar naudotojo vardas ir slaptažodis tinka ir kiek įrenginių turi paskyra. Jei šioje svetainėje pakeitėte slaptažodį, čia įveskite naująjį.
3. **Serverių adresai:** **MQTT Hostname** ir **Web API Hostname** palikite tokius, kokie yra.
4. **Tinklas:** Node-RED turi pasiekti internetą per 8883 prievadą (MQTT per TLS) ir 443 prievadą (HTTPS). 0.5.0 versijos mazgai naudoja tik 8883 prievadą ir tikrina serverio sertifikatą. Jei 8883 prievadas užblokuotas, mazgai negali prisijungti. Senesnės versijos persijungdavo į 1883 prievadą be šifravimo, o 0.5.0 to niekada nedaro.
5. **Versijos:** 0.5.0 versijos mazgams reikia Node-RED 4.1 ar naujesnės ir Node.js 22.9 ar naujesnės versijos. Jei jūsų versijos senesnės, likite prie 0.4 mazgų versijos.
6. **Patikrinkite slaptažodį:** naršyklėje atidarykite [/api/v1/devices](/api/v1/devices) ir prisijunkite savo naudotojo vardu ir slaptažodžiu. Turėtumėte pamatyti tekstinį puslapį apie savo įrenginius. Jei gaunate klaidą, [atkurkite slaptažodį](/lost-password).

Jei paslauga atmeta ryšį, mazgas po savimi rodo priežastį, pavyzdžiui, „refused: not authorized“. Node-RED žurnalas rodo, ką daro mazgai, įskaitant jų versiją, kai jie prisijungia. Žr. [kaip paprašyti pagalbos](/help/troubleshoot/asking-for-help).
