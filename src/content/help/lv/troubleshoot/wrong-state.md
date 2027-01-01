---
title: Lietotne rāda nepareizu stāvokli
summary: Kad Alexa vai Google lietotne rāda gaismu kā izslēgtu, lai gan tā ir ieslēgta, vai vecu temperatūru.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Lietotnes rāda pēdējo stāvokli, ko ziņoja jūsu plūsma. Ja tas ir nepareizs, plūsma neziņo par izmaiņām.

1. **Vai ierīcei ir ieslēgts Ziņot stāvokli?** Skatiet [stāvokļa ziņošana](/help/state/report-state).
2. **Vai stāvokļa mezgls saņem izmaiņas?** Pirms stāvokļa mezgla pievienojiet debug mezglu. Izmaiņām, kas veiktas pašā ierīcē (tās poga, taimeris), vajadzīgs ārpusjoslas (out-of-band) atjauninājums no jūsu plūsmas.
3. **Vai ziņojums ir pareizā formātā?** Tam jābūt `msg.payload.state` ar pareiziem nosaukumiem un vērtībām. Skatiet [stāvokļa ziņojumi](/help/reference/state-messages). Meklējiet brīdinājumus Node-RED atkļūdošanas sānjoslā: stāvokļa mezgls pasaka, kas jālabo, piemēram, `brightness must be a whole number from 0 to 100; got 500`.
4. **Vai `msg.acknowledge` ir true?** Kad Auto Acknowledge ir izslēgts, komandas pienāk ar `false`, un to stāvoklis netiek ziņots.
5. **Relatīvas izmaiņas:** komandām "brighter" vai "raise the temperature" stāvokļa mezgls pieskaita izmaiņu pēdējam stāvoklim, ko tas ziņoja. Node-RED mezglu versija 0.6.0 saglabā šo stāvokli, kad veicat izvietošanu, un pēc Node-RED startēšanas, tiklīdz tai ir ierīču saraksts, tā izmanto pēdējo stāvokli, kas ir pakalpojumā. Vecākas versijas pēc startēšanas vai izvietošanas stāvokli nezina. Vienreiz nosūtiet ierīces patieso stāvokli no savas plūsmas, kā arī pēc katras izmaiņas, kas veikta pašā ierīcē.
6. **Tā pati vērtība divreiz:** pēdējā jūsu plūsmas nosūtītā stāvokļa atkārtojums tiek atmests, un atjauninājumi, kas pienāk pussekundes laikā viens pēc otra, tiek apvienoti. Kad varat, ziņojiet rezultātu (`volume: 40`), nevis izmaiņu (`volumeDelta: 5`), lai lietotne rādītu patieso vērtību.
