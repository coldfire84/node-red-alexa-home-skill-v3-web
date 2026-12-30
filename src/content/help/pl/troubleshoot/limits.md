---
title: "Osiągnięto limit"
summary: Limity na konto i na urządzenie oraz kiedy się odnawiają.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Limity chronią usługę i sprawiają, że jest szybka i niezawodna dla wszystkich. Jest bardzo mało prawdopodobne, że osiągniesz je przy codziennym używaniu. Możesz je osiągnąć podczas testów.

| Co | Limit |
|---|---|
| Urządzenia na konto | 300, tyle, ile pozwala Alexa |
| Zapytania Alexy o stan (np. urządzenie otwarte w aplikacji Alexa) | 250 na urządzenie na godzinę |
| Zapytania Google (polecenia i stan) | 1000 na konto na godzinę |
| Łączenie skilla Alexa | 20 na konto na godzinę |

Polecenia nie wliczają się do limitu zapytań Alexy o stan. Logowanie, rejestracja i inne strony też mają limity na adres, aby chronić przed nadużyciami.

## Gdy osiągniesz limit {#reached}

- **Zapytania Alexy o stan:** aplikacja Alexa nie może pokazać stanu tego urządzenia, dopóki nie minie godzina. Pasek boczny debugowania w Node-RED pokazuje ostrzeżenie. Nie zostawiaj aplikacji Alexa otwartej na urządzeniu przez długi czas.
- **Zapytania Google:** Google jest odrzucany, dopóki nie minie godzina.
- **Łączenie:** odczekaj godzinę, zanim połączysz ponownie.

Limity mogą się zmienić bez uprzedzenia.
