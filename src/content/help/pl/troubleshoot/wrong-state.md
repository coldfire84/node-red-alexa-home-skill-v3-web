---
title: "Aplikacja pokazuje zły stan"
summary: Gdy aplikacja Alexa lub Google pokazuje światło jako wyłączone, choć jest włączone, albo starą temperaturę.
order: 3
source: 1
related: state/report-state, reference/state-messages
---

Aplikacje pokazują ostatni stan zgłoszony przez Twój przepływ. Jeśli jest zły, przepływ nie zgłasza zmiany.

1. **Czy Raportuj stan jest włączone** dla urządzenia? Zobacz [raportowanie stanu](/help/state/report-state).
2. **Czy węzeł stanu dostaje zmianę?** Dodaj węzeł debug przed węzłem stanu. Zmiany wprowadzone na samym urządzeniu (jego przycisk, timer) wymagają aktualizacji poza pasmem (out-of-band) z Twojego przepływu.
3. **Czy wiadomość ma właściwy format?** Musi to być `msg.payload.state` z właściwymi nazwami i wartościami. Zobacz [wiadomości stanu](/help/reference/state-messages). Poszukaj ostrzeżeń na pasku bocznym debugowania w Node-RED.
4. **Czy `msg.acknowledge` ma wartość true?** Przy wyłączonym Auto Acknowledge polecenia przychodzą z `false` i ich stan nie jest zgłaszany.
5. **Zmiany względne:** „brighter” czy „raise the temperature” nie są zamieniane na stan. Zgłaszaj zamiast tego wynikową wartość.
6. **Ta sama wartość dwa razy:** aktualizacja identyczna z poprzednią jest pomijana, więc powtarzane małe zmiany mogą przepaść. Zgłaszaj wynik (`volume: 40`), a nie zmianę (`volumeDelta: 5`).
