---
title: Tipi di dispositivo e cosa supporta ogni assistente
summary: Scegli il tipo e le interfacce giuste, e scopri cosa ne fanno Alexa e Google.
order: 1
source: 7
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
| Sensore di contatto | Sì | Sì | Porte e finestre |
| Sensore di movimento | Sì | Sì | Rilevatori di movimento |
| Sensore di temperatura/umidità | Sì | Sì | Temperatura e umidità interna o esterna |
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
| Scena | "Attiva Serata film" | Attivare, e spegnere se l'opzione è attiva | Attivare, e spegnere se l'opzione è attiva |
| Ingresso | "Cambia l'ingresso di Sintoamplificatore su HDMI 1" | Sì | Sì |
| Canale | "Metti il canale 101 su TV soggiorno" | Sì | Per numero |
| Riproduzione | "Metti in pausa TV cucina" | Sì | Pausa, riprendi, stop, successivo, precedente |
| Altoparlante | "Imposta il volume di Sintoamplificatore a 50" | Sì | Volume e disattivazione dell'audio |
| Altoparlante (base) | "Alza il volume di Sintoamplificatore" | Sì | Alzare e abbassare il volume, disattivare l'audio |
| Sensore di contatto | "Finestra cucina è aperta?" | Sì | Sì |
| Sensore di movimento | Avvia una routine di Alexa | Sì | Mostrato nell'app Google Home |
| Sensore di temperatura | "Che temperatura c'è in soggiorno?" | Sì | Sì |
| Sensore di umidità | Mostrato insieme al dispositivo; Alexa non elenca richieste vocali per questo sensore | Sì | Sì |

La versione 0.5.0 dei nodi Node-RED passa al tuo flow ogni comando di questa tabella, da qualunque assistente arrivi. Consulta i [messaggi per ogni interfaccia](/help/reference/messages) per sapere cosa arriva. I nomi degli ingressi sono in [TV e sintoamplificatori](/help/recipes/locks-scenes-media#inputs).

## Da sapere {#notes}

- I **termostati** hanno una sola temperatura desiderata. I termostati con temperature desiderate separate per riscaldamento e raffreddamento non sono supportati. Hanno bisogno della modalità Riscaldamento o Raffreddamento (Alexa ne richiede una). Le temperature arrivano al tuo flusso nella scala del dispositivo, sia da Alexa sia da Google. Un termostato in Fahrenheit usato con Google richiede la versione 0.6.0 dei nodi Node-RED.
- L'**intervallo** va da 0 (chiuso) a 100 (aperto) per le tende, e da 0 a 10 per gli altri dispositivi, con basso (1), medio (5) e alto (10).
- La **temperatura colore** ha bisogno di un intervallo in kelvin interi da 1000 a 10000. Le tonalità con nome di Alexa vanno da 2200 (bianco caldo) a 7000 (bianco freddo).
- **Altoparlante (base)** non può essere impostato su un volume. Alexa e Google lo alzano o lo abbassano a passi.
- **Si può spegnere** (per Attività/ scena) ti permette di dire "spegni" a una scena. Consulta [spegnere una scena](/help/recipes/locks-scenes-media#scene-off).
- **Altoparlante (base)** con Google, e **Si può spegnere**, richiedono la versione 0.5.0 dei nodi Node-RED. Sono disponibili quando il servizio ha visto sul tuo account un bridge con quella versione, e nessuno più vecchio.
- I **sensori** non ricevono comandi. Attiva Segnala stato e invia il loro stato dal tuo flow. Google mostra un sensore quando il servizio gli ha inviato l'elenco dei tuoi dispositivi, e la sua lettura quando il tuo flow ne ha segnalata una.
- L'intervallo di temperatura di un termostato viene inviato anche a Google, quindi Google offre solo temperature al suo interno.
- **Umidità** si può aggiungere a un sensore di temperatura o a un termostato. Richiede la versione 0.6.0 dei nodi Node-RED, che inviano `humidity` al servizio.
- **Mostra come tenda in Google Home** (per Tenda interna) invia la tenda a Google come tenda a scorrimento, che accetta gli stessi comandi. Alexa continua a ricevere una tenda interna.
- Le funzioni di Alexa variano per paese e lingua. Amazon le elenca nel suo [elenco delle interfacce](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html).

## Nomi nella documentazione di Alexa e Google {#names}

Amazon e Google hanno ciascuno un proprio nome per ogni interfaccia. Usa questi nomi per cercarle nella documentazione per sviluppatori di [Alexa](https://developer.amazon.com/en-US/docs/alexa/device-apis/list-of-interfaces.html) e di [Google](https://developers.home.google.com/cloud-to-cloud/traits).

| Interfaccia | Interfaccia Alexa | Trait Google |
|---|---|---|
| Accensione | `Alexa.PowerController` | `OnOff` |
| Luminosità | `Alexa.BrightnessController` | `Brightness` |
| Colore | `Alexa.ColorController` | `ColorSetting` |
| Temperatura colore | `Alexa.ColorTemperatureController` | `ColorSetting` |
| Percentuale | `Alexa.PercentageController` | nessuno |
| Intervallo | `Alexa.RangeController` | `OpenClose` (tende), `FanSpeed` (ventilatori e termostati) |
| Termostato | `Alexa.ThermostatController`, una sola temperatura desiderata | `TemperatureSetting` |
| Serratura | `Alexa.LockController` | `LockUnlock` |
| Scena | `Alexa.SceneController` | `Scene` |
| Ingresso | `Alexa.InputController` | `InputSelector` |
| Canale | `Alexa.ChannelController` | `Channel` |
| Riproduzione | `Alexa.PlaybackController` | `TransportControl`, `MediaState` |
| Altoparlante | `Alexa.Speaker` | `Volume` |
| Altoparlante (base) | `Alexa.StepSpeaker` | `Volume` (in un solo senso, senza livello del volume) |
| Sensore di contatto | `Alexa.ContactSensor` | `OpenClose` |
| Sensore di movimento | `Alexa.MotionSensor` | `OccupancySensing` |
| Sensore di temperatura | `Alexa.TemperatureSensor` | `TemperatureSetting` (temperatura della stanza) |
| Sensore di umidità | `Alexa.HumiditySensor` | `HumiditySetting` (sensori), `TemperatureSetting` (termostati) |
