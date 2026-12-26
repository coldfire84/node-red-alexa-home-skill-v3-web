---
title: Mazgas rodo „disconnected“
summary: Kai Node-RED negali prisijungti prie paslaugos.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Node-RED mazgai prie paslaugos jungiasi jūsų naudotojo vardu ir slaptažodžiu, šifruotu ryšiu.

1. **Ar paskyra patvirtinta?** Mazgai negali prisijungti, kol jūsų el. pašto adresas nepatvirtintas.
2. **Naudotojo vardas ir slaptažodis:** dukart spustelėkite mazgą, pieštuko mygtuku atidarykite savo paskyrą ir įveskite juos iš naujo. Jei šioje svetainėje pakeitėte slaptažodį, čia įveskite naująjį.
3. **Serverių adresai:** **MQTT Hostname** ir **Web API Hostname** palikite tokius, kokie yra.
4. **Tinklas:** Node-RED turi pasiekti internetą per 8883 prievadą (MQTT per TLS) ir 443 prievadą (HTTPS). Jei 8883 prievadas užblokuotas, 0.4.68 versijos mazgai persijungia į 1883 prievadą be šifravimo; kad ryšys liktų šifruotas, leiskite 8883 ir blokuokite 1883.
5. **Patikrinkite slaptažodį:** naršyklėje atidarykite [/api/v1/devices](/api/v1/devices) ir prisijunkite savo naudotojo vardu ir slaptažodžiu. Turėtumėte pamatyti tekstinį puslapį apie savo įrenginius. Jei gaunate klaidą, [atkurkite slaptažodį](/lost-password).

Node-RED žurnalas rodo, ką daro mazgai, įskaitant jų versiją: žr. [kaip paprašyti pagalbos](/help/troubleshoot/asking-for-help).
