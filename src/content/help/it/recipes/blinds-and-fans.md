---
title: Tende e ventilatori
summary: Apri, chiudi e posiziona le tende; imposta la velocità dei ventilatori.
order: 5
source: 2
related: devices/types, reference/messages
---

**Tipo di dispositivo:** Tenda interna o Tapparella esterna, oppure Ventilatore. **Interfaccia:** Intervallo (e Accensione per un ventilatore). Funziona con Alexa e Google.

Per le tende, 0 è chiuso e 100 è aperto. Per i ventilatori e gli altri dispositivi l'intervallo va da 0 a 10: basso è 1, medio 5 e alto 10.

## Cosa puoi dire {#say}

```say
"Alexa, apri [[device|Lounge Blind]]"
"Alexa, imposta [[device|Lounge Blind]] a 50"
"Hey Google, chiudi [[device|Lounge Blind]]"
```

## Il flow {#flow}

Questo flow è per una tenda comandata da un modulo per tapparelle Tasmota. Ricorda la posizione, così "alza" e "abbassa" funzionano, e segnala la nuova posizione come stato.

```flow blinds
```

## Importalo {#import}

1. Scegli **Copia flow**, poi in Node-RED apri il menu principale e scegli **Import**. Incolla e scegli **Import**.
2. Fai doppio clic su ogni nodo **alexa-smart-home-v3** (e sul suo nodo di stato), scegli il tuo account e il tuo dispositivo, poi scegli **Done**.
3. Scegli il tuo broker MQTT in **Send to the blind**. La function invia al topic Tasmota [[topic]], ricavato dal nome del tuo dispositivo. Se la tua tenda usa un altro topic, cambialo nella function.
4. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Cosa arriva nel tuo flow {#messages}

| Dici | msg.command | msg.payload |
|---|---|---|
| "apri", "chiudi", "imposta a 50" | `SetRangeValue` | `100`, `0`, `50` |
| "alza", "abbassa" (solo Alexa) | `AdjustRangeValue` | `10` o `-10` |

## Ventilatori {#fans}

Con Google la velocità di un ventilatore arriva come testo, da `"S1"` a `"S10"`. Se colleghi direttamente il nodo di stato, viene segnalata come `rangeValue` da 1 a 10. Nello stato che costruisce il tuo flow, convertila prima in un numero. Se il ventilatore ha l'interfaccia Accensione, segnala un ventilatore spento con `power`, non con una velocità pari a 0.
