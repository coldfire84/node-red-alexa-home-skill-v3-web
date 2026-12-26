---
title: Programėlė rodo neteisingą būseną
summary: Kai Alexa ar Google programėlė rodo, kad šviestuvas išjungtas, nors jis įjungtas, arba seną temperatūrą.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Programėlės rodo paskutinę būseną, kurią pranešė jūsų srautas. Jei ji neteisinga, srautas nepraneša apie pokytį.

1. **Ar įrenginiui įjungta Pranešti būseną?** Žr. [būsenos pranešimai](/help/state/report-state).
2. **Ar būsenos mazgas gauna pokytį?** Prieš būsenos mazgą pridėkite debug mazgą. Pačiame įrenginyje atlikti pokyčiai (jo mygtukas, laikmatis) reikalauja atnaujinimo ne per komandą (out-of-band) iš jūsų srauto.
3. **Ar pranešimo formatas teisingas?** Tai turi būti `msg.payload.state` su teisingais pavadinimais ir reikšmėmis. Žr. [būsenos pranešimai](/help/reference/state-messages). Ieškokite įspėjimų Node-RED derinimo šoninėje juostoje.
4. **Ar `msg.acknowledge` yra true?** Kai Auto Acknowledge išjungtas, komandos atkeliauja su `false`, ir jų būsena nepranešama.
5. **Santykiniai pakeitimai:** „brighter“ ar „raise the temperature“ nepaverčiami būsena. Vietoj to praneškite gautą reikšmę.
6. **Ta pati reikšmė du kartus:** atnaujinimas, identiškas ankstesniam, atmetamas, todėl pasikartojantys maži pokyčiai gali pasimesti. Praneškite rezultatą (`volume: 40`), o ne pokytį (`volumeDelta: 5`).
