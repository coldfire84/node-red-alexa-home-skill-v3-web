---
title: "Aplikacja pokazuje zły stan"
summary: Gdy aplikacja Alexa lub Google pokazuje światło jako wyłączone, choć jest włączone, albo starą temperaturę.
order: 3
source: 3
related: state/report-state, reference/state-messages
---

Aplikacje pokazują ostatni stan zgłoszony przez Twój przepływ. Jeśli jest zły, przepływ nie zgłasza zmiany.

1. **Czy Raportuj stan jest włączone** dla urządzenia? Zobacz [raportowanie stanu](/help/state/report-state).
2. **Czy węzeł stanu dostaje zmianę?** Dodaj węzeł debug przed węzłem stanu. Zmiany wprowadzone na samym urządzeniu (jego przycisk, timer) wymagają aktualizacji poza pasmem (out-of-band) z Twojego przepływu.
3. **Czy wiadomość ma właściwy format?** Musi to być `msg.payload.state` z właściwymi nazwami i wartościami. Zobacz [wiadomości stanu](/help/reference/state-messages). Poszukaj ostrzeżeń na pasku bocznym debugowania w Node-RED: węzeł stanu mówi, co poprawić, np. `brightness must be a whole number from 0 to 100; got 500`.
4. **Czy `msg.acknowledge` ma wartość true?** Przy wyłączonym Auto Acknowledge polecenia przychodzą z `false` i ich stan nie jest zgłaszany.
5. **Zmiany względne:** dla „brighter” czy „raise the temperature” węzeł stanu dodaje zmianę do ostatniego zgłoszonego stanu. Węzły Node-RED w wersji 0.6.0 zachowują ten stan po deploy, a po starcie Node-RED węzeł stanu używa ostatniego stanu znanego usłudze, gdy ma już listę urządzeń. Starsze wersje nie znają stanu po starcie ani po deploy. Wyślij raz z przepływu rzeczywisty stan urządzenia, a potem po każdej zmianie wprowadzonej na urządzeniu.
6. **Ta sama wartość dwa razy:** powtórzenie ostatniego stanu wysłanego przez Twój przepływ jest pomijane, a aktualizacje w odstępie do pół sekundy są łączone. Gdy możesz, zgłaszaj wynik (`volume: 40`) zamiast zmiany (`volumeDelta: 5`), aby aplikacja pokazywała rzeczywistą wartość.
