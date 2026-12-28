---
title: Tipi di dispositivo e cosa supporta ogni assistente
summary: Scegli il tipo e le interfacce giuste, e scopri cosa ne fanno Alexa e Google.
order: 1
source: 1
contexts: device-form
related: devices/naming, recipes/lights, state/report-state
---

Ogni dispositivo ha un **tipo di dispositivo** (cos'è) e una o più **interfacce** (cosa sa fare). Il tipo determina l'icona e le parole che gli assistenti capiscono. Le interfacce determinano quali comandi arrivano al tuo flow.

Alexa riceve tutte le interfacce. Google riceve le interfacce che hanno una funzione Google corrispondente, e solo per i tipi di dispositivo che Google supporta. Non servono dispositivi separati per Alexa e Google.

## Tipi di dispositivo {#types}

| Tipo di dispositivo | Alexa | Google | Adatto per |
|---|---|---|---|
| Luce/ lampadina | Sì | Sì | Lampade, lampadine, strisce LED |
| Presa smart | Sì | Sì | Qualsiasi cosa collegata alla presa: ventilatori, stufette, bollitori |
| Interruttore smart | Sì | Sì | Interruttori a muro e relè |
| Ventilatore | Sì | Sì | Ventilatori con più velocità |
| Tenda interna, Tapparella esterna | Sì | Sì | Tende, tapparelle, tende da sole |
| Termostato/ climatizzazione | Sì | Sì | Riscaldamento, aria condizionata |
| Serratura smart | Sì | Sì | Serrature delle porte |
| Attività/ scena | Sì | Sì | Più dispositivi insieme ("serata film") |
| Dispositivo multimediale | Sì | Sì | TV, lettori multimediali, sintoamplificatori |
| Altoparlante | Sì | Sì | Amplificatori e altoparlanti |
| Sensore di contatto | Sì | No | Porte e finestre |
| Sensore di movimento | Sì | No | Rilevatori di movimento |
| Sensore di temperatura | Sì | No | Temperatura interna o esterna |
| Avanzato/ altro | Sì | No | Tutto il resto (solo Alexa) |

## Interfacce {#interfaces}

| Interfaccia | Cosa puoi dire | Alexa | Google |
|---|---|---|---|
| Accensione | "Accendi Luce cucina" | Sì | Sì |
| Luminosità | "Imposta Luce soggiorno al 50%", "Abbassa Luce soggiorno" | Sì | Impostare un livello |
| Colore | "Imposta Luce soggiorno su verde" | Sì | Sì |
| Temperatura colore | "Imposta Luce soggiorno su bianco caldo", "Rendila più fredda" | Sì | Impostare una tonalità |
| Percentuale | "Imposta Ventilatore camera al 50%" | Sì | No |
| Intervallo | "Apri Tapparella cucina", "Imposta la velocità del ventilatore a 3" | Sì | Tende, ventilatori e termostati |
| Termostato | "Imposta Termostato a 21 gradi" | Sì | Sì |
| Serratura | "Chiudi a chiave Porta d'ingresso" | Sì | Sì, con un PIN facoltativo |
| Scena | "Attiva Serata film" | Sì | Sì |
| Ingresso | "Cambia l'ingresso di Sintoamplificatore su HDMI 1" | Sì | Non passato a Node-RED |
| Canale | "Metti il canale 101 su TV soggiorno" | Sì | Non passato a Node-RED |
| Riproduzione | "Metti in pausa TV cucina" | Sì | No |
| Altoparlante | "Imposta il volume di Sintoamplificatore a 50" | Sì | Solo volume |
| Altoparlante (base) | "Alza il volume di Sintoamplificatore" | Sì | No |
| Sensore di contatto | "Finestra cucina è aperta?" | Sì | No |
| Sensore di movimento | Avvia una routine di Alexa | Sì | No |
| Sensore di temperatura | "Che temperatura c'è in soggiorno?" | Sì | No |

"Non passato a Node-RED": il servizio riceve questi comandi di Google, ma gli attuali nodi Node-RED (versione 0.4.68) non li passano al tuo flow e mostrano invece l'avviso "Google Assistant command unsupported!". Per questi comandi usa Alexa.

## Da sapere {#notes}

- I **termostati** hanno bisogno della modalità Riscaldamento o Raffreddamento (Alexa ne richiede una). Google usa sempre i gradi Celsius, qualunque scala tu imposti, quindi usa Celsius per un termostato che controlli con Google.
- L'**intervallo** va da 0 (chiuso) a 100 (aperto) per le tende, e da 0 a 10 per gli altri dispositivi, con basso (1), medio (5) e alto (10).
- La **temperatura colore** ha bisogno di un intervallo in kelvin interi da 1000 a 10000. Le tonalità con nome di Alexa vanno da 2200 (bianco caldo) a 7000 (bianco freddo).
- I **sensori** non ricevono comandi. Attiva Segnala stato e invia il loro stato dal tuo flow.
- Le funzioni di Alexa variano per paese e lingua. Amazon le elenca nel suo [elenco delle interfacce](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).
