---
title: Ensimmäinen työnkulkusi
summary: Näe, miten äänikomento saapuu Node-REDiin. Älylaitteita ei tarvita.
order: 7
step: 5
source: 1
---

Tämä työnkulku näyttää jokaisen komennon Node-REDin debug-sivupalkissa, joten voit testata kaiken ennen kuin liität oikeita laitteita.

```flow first-flow
```

## Tuo se {#import}

1. Valitse yllä **Kopioi työnkulku**.
2. Avaa Node-REDissä päävalikko ja valitse **Import**.
3. Liitä työnkulku ja valitse **Import**. Sijoita se sitten napsauttamalla työtilaa.
4. Kaksoisnapsauta **alexa-smart-home-v3**-solmua, valitse tilisi ja laitteesi ja valitse sitten **Done**.
5. Valitse **Deploy**.

## Kokeile {#try}

1. Avaa Node-REDin debug-sivupalkki (ötökkäkuvake oikeassa yläkulmassa).
2. Sano "Alexa, turn on [[device]]" tai "Hey Google, turn on [[device]]".
3. Sivupalkkiin tulee viesti, jossa `msg.command` on `TurnOn` ja `msg.payload` on `"ON"`.

```check
Sinulla on nyt toimiva äänikomento. Korvaa seuraavaksi debug-solmu jollakin, joka ohjaa oikeaa laitetta: [työnkulkureseptit](/help/recipes) näyttävät miten.
```

Jos mitään ei saavu, katso [Alexa sanoo, että laite ei vastaa](/help/troubleshoot/not-responding).
