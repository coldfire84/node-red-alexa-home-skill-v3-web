---
title: Programėlė rodo neteisingą būseną
summary: Kai Alexa ar Google programėlė rodo, kad šviestuvas išjungtas, nors jis įjungtas, arba seną temperatūrą.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Programėlės rodo paskutinę būseną, kurią pranešė jūsų srautas. Jei ji neteisinga, srautas nepraneša apie pokytį.

1. **Ar įrenginiui įjungta Pranešti būseną?** Žr. [būsenos pranešimai](/help/state/report-state).
2. **Ar būsenos mazgas gauna pokytį?** Prieš būsenos mazgą pridėkite debug mazgą. Pačiame įrenginyje atlikti pokyčiai (jo mygtukas, laikmatis) reikalauja atnaujinimo ne per komandą (out-of-band) iš jūsų srauto.
3. **Ar pranešimo formatas teisingas?** Tai turi būti `msg.payload.state` su teisingais pavadinimais ir reikšmėmis. Žr. [būsenos pranešimai](/help/reference/state-messages). Ieškokite įspėjimų Node-RED derinimo šoninėje juostoje: būsenos mazgas nurodo, ką pataisyti, pavyzdžiui, `brightness must be a whole number from 0 to 100; got 500`.
4. **Ar `msg.acknowledge` yra true?** Kai Auto Acknowledge išjungtas, komandos atkeliauja su `false`, ir jų būsena nepranešama.
5. **Santykiniai pakeitimai:** komandoms „brighter“ ar „raise the temperature“ būsenos mazgas prideda pokytį prie paskutinės savo praneštos būsenos. Node-RED mazgų versija 0.6.0 išsaugo tą būseną, kai diegiate (Deploy), o paleidus Node-RED naudoja paskutinę paslaugos turimą būseną, kai tik gauna įrenginių sąrašą. Senesnės versijos po paleidimo ar diegimo būsenos nežino. Vieną kartą nusiųskite tikrąją įrenginio būseną iš savo srauto, taip pat po kiekvieno pakeitimo, atlikto pačiame įrenginyje.
6. **Ta pati reikšmė du kartus:** paskutinės jūsų srauto išsiųstos būsenos pakartojimas atmetamas, o per pusę sekundės vienas po kito gauti atnaujinimai sujungiami. Kai galite, praneškite rezultatą (`volume: 40`), o ne pokytį (`volumeDelta: 5`), kad programėlė rodytų tikrąją reikšmę.
