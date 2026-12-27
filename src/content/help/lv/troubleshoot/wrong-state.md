---
title: Lietotne rāda nepareizu stāvokli
summary: Kad Alexa vai Google lietotne rāda gaismu kā izslēgtu, lai gan tā ir ieslēgta, vai vecu temperatūru.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Lietotnes rāda pēdējo stāvokli, ko ziņoja jūsu plūsma. Ja tas ir nepareizs, plūsma neziņo par izmaiņām.

1. **Vai ierīcei ir ieslēgts Ziņot stāvokli?** Skatiet [stāvokļa ziņošana](/help/state/report-state).
2. **Vai stāvokļa mezgls saņem izmaiņas?** Pirms stāvokļa mezgla pievienojiet debug mezglu. Izmaiņām, kas veiktas pašā ierīcē (tās poga, taimeris), vajadzīgs ārpusjoslas (out-of-band) atjauninājums no jūsu plūsmas.
3. **Vai ziņojums ir pareizā formātā?** Tam jābūt `msg.payload.state` ar pareiziem nosaukumiem un vērtībām. Skatiet [stāvokļa ziņojumi](/help/reference/state-messages). Meklējiet brīdinājumus Node-RED atkļūdošanas sānjoslā.
4. **Vai `msg.acknowledge` ir true?** Kad Auto Acknowledge ir izslēgts, komandas pienāk ar `false`, un to stāvoklis netiek ziņots.
5. **Relatīvas izmaiņas:** "brighter" vai "raise the temperature" netiek pārvērstas par stāvokli. Tā vietā ziņojiet iegūto vērtību.
6. **Tā pati vērtība divreiz:** atjauninājums, kas identisks iepriekšējam, tiek atmests, tāpēc atkārtotas nelielas izmaiņas var pazust. Ziņojiet rezultātu (`volume: 40`), nevis izmaiņu (`volumeDelta: 5`).
