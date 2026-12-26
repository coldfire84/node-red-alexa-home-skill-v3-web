---
title: Kā tas darbojas
summary: Kas notiek starp "Alexa, turn on the lamp" un jūsu Node-RED plūsmu.
order: 1
source: 2
---

Šī vietne savieno Alexa un Google Home ar jūsu Node-RED. Šeit jūs aprakstāt savas ierīces, sasaistāt savu Alexa vai Google kontu, un Node-RED katru komandu saņem kā ziņojumu, uz kuru jūsu plūsma var reaģēt.

```sources
```

```diagram
voice | Jūs sakāt | "Alexa, turn on the lamp"
cloud | Alexa vai Google | Nosūta komandu uz šo vietni
server | Šī vietne | Nodod to jūsu Node-RED pa drošu savienojumu
workflow | Jūsu plūsma | Saņem msg.command un msg.payload
light-bulb | Jūsu ierīce | Ieslēdzas, un pēc tam jūsu plūsma var ziņot tās jauno stāvokli
```

## Kas jums vajadzīgs {#what-you-need}

- Node-RED, kas darbojas mājas serverī, nelielā vienplates datorā vai jebkurā datorā, kas vienmēr ir ieslēgts.
- Alexa lietotne vai Google Home lietotne jūsu tālrunī.
- Kaut kas, ko vadīt: viedās kontaktdakšas, gaismas vai jebkas, ar ko Node-RED var sazināties. Sākumam aparatūra nemaz nav vajadzīga: jūsu pirmā plūsma tikai parāda komandu Node-RED.

## Soļi {#steps}

1. Izveidojiet un verificējiet savu kontu.
2. Pievienojiet savu pirmo ierīci šajā vietnē.
3. Instalējiet Node-RED mezglus un pierakstieties ar savu kontu.
4. Savienojiet Alexa vai Google Home, vai abus.
5. Izveidojiet savu pirmo plūsmu un izmēģiniet balss komandu.

Katrs solis aizņem dažas minūtes. Otru asistentu varat pievienot jebkurā laikā vēlāk.
