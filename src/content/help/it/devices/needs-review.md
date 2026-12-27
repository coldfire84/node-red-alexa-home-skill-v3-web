---
title: "Da controllare": cosa significa e come risolvere
summary: I dispositivi salvati prima dei controlli attuali potrebbero richiedere una modifica. Qui trovi ogni problema e la sua soluzione.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Un'etichetta **Da controllare** accanto a un dispositivo in **I miei dispositivi** significa che il dispositivo è stato salvato prima che il sito controllasse i dispositivi come fa oggi. La maggior parte di questi dispositivi continua a funzionare. Alcuni problemi tengono un dispositivo fuori da Alexa finché non li risolvi.

Scegli l'etichetta per aprire il modulo del dispositivo all'elenco dei problemi. Puoi salvare altre modifiche e risolvere i problemi quando vuoi.

## Nome {#friendlyName}

**Effetto:** un nome con segni di punteggiatura diversi dagli apostrofi (ad esempio *Luce #2*) potrebbe non arrivare affatto ad Alexa, quindi il dispositivo manca nell'app Alexa.

**Soluzione:** rinominalo usando solo lettere, numeri, spazi e apostrofi. Poi usa il nuovo nome con Alexa e aggiorna le routine. Consulta [Dare un nome ai dispositivi](/help/devices/naming).

## Descrizione {#description}

**Effetto:** Alexa ha bisogno di una descrizione da 1 a 128 caratteri. Finché non la correggi, Alexa riceve una descrizione accorciata, o "Device controlled by Node-RED" se non ce n'è nessuna.

**Soluzione:** inserisci una breve descrizione, come *Lampada vicino al divano*.

## Tipo di dispositivo {#displayCategories}

**Effetto:** finché non lo correggi, ad Alexa viene comunicato che il dispositivo è di tipo **Avanzato/ altro**, un tipo che Google non supporta.

**Soluzione:** scegli dall'elenco il tipo più adatto.

## Interfacce {#capabilities}

**Effetto:** un'interfaccia che il sito non conosce non fa nulla; un dispositivo ha bisogno di almeno un'interfaccia conosciuta.

**Soluzione:** scegli almeno un'interfaccia dall'elenco.

## Modalità termostato {#thermostatModes}

**Effetto:** finché non ha Riscaldamento o Raffreddamento, ad Alexa viene comunicato che il termostato ha Riscaldamento.

**Soluzione:** seleziona Riscaldamento, Raffreddamento o entrambi.

## Scala di temperatura {#temperatureScale}

**Effetto:** finché non è impostata una scala, ad Alexa e Google viene comunicato Celsius.

**Soluzione:** scegli Celsius o Fahrenheit.

## Intervallo di temperatura {#temperatureRange}

**Effetto:** Alexa e Google usano questo intervallo per rifiutare le impostazioni che ne sono fuori, quindi un minimo superiore al massimo ne impedisce il funzionamento.

**Soluzione:** inserisci un minimo inferiore al massimo, o lascia vuoti entrambi.

## Intervallo di temperatura colore {#colorTemperatureRange}

**Effetto:** l'intervallo dice ad Alexa e Google quali tonalità di bianco può mostrare la luce. Le tonalità di Alexa vanno da 2200 (bianco caldo) a 7000 (bianco freddo).

**Soluzione:** inserisci numeri interi da 1000 a 10000, con il minimo inferiore al massimo.

## Verifica che funzioni {#check}

Dopo il salvataggio l'etichetta scompare e il dispositivo viene inviato di nuovo ad Alexa e Google entro pochi secondi.
