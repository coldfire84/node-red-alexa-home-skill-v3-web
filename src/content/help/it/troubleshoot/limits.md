---
title: Hai raggiunto un limite
summary: I limiti per account e per dispositivo, e quando si azzerano.
order: 5
source: 2
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

I limiti proteggono il servizio e lo mantengono veloce e affidabile per tutti. È molto improbabile raggiungerli nell'uso quotidiano. Potresti raggiungerli durante le prove.

| Cosa | Limite |
|---|---|
| Dispositivi per account | 300, il massimo consentito da Alexa |
| Richieste di stato di Alexa (ad esempio un dispositivo aperto nell'app Alexa) | 250 per dispositivo, all'ora |
| Richieste di Google (comandi e stato) | 1.000 per account, all'ora |
| Collegamento della skill Alexa | 20 per account, all'ora |

I comandi non contano per il limite delle richieste di stato di Alexa. Anche l'accesso, la registrazione e altre pagine hanno limiti per indirizzo, per proteggere dagli abusi.

## Quando ne raggiungi uno {#reached}

- **Richieste di stato di Alexa:** l'app Alexa non può mostrare lo stato di quel dispositivo fino allo scadere dell'ora. La barra laterale di debug di Node-RED mostra un avviso. Non lasciare l'app Alexa aperta a lungo su un dispositivo.
- **Richieste di Google:** Google viene rifiutato fino allo scadere dell'ora.
- **Collegamento:** aspetta un'ora prima di collegare di nuovo.

I limiti possono cambiare senza preavviso.
