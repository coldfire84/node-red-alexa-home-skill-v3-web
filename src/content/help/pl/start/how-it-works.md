---
title: Jak to działa
summary: Co dzieje się między „Alexa, włącz lampę” a Twoim przepływem w Node-RED.
order: 1
source: 2
---

Ta strona łączy Alexę i Google Home z Twoim własnym Node-RED. Opisujesz tutaj swoje urządzenia, łączysz konto Alexa lub Google, a Node-RED odbiera każde polecenie jako wiadomość, na którą może zareagować Twój przepływ.

```sources
```

```diagram
voice | Mówisz | „Alexa, włącz lampę”
cloud | Alexa lub Google | Wysyła polecenie do tej strony
server | Ta strona | Przekazuje je do Twojego Node-RED przez bezpieczne połączenie
workflow | Twój przepływ | Odbiera msg.command i msg.payload
light-bulb | Twoje urządzenie | Włącza się, a potem Twój przepływ może zgłosić jego nowy stan
```

## Czego potrzebujesz {#what-you-need}

- Node-RED na serwerze domowym, małym komputerze jednopłytkowym lub dowolnym komputerze, który jest stale włączony.
- Aplikację Alexa lub aplikację Google Home na telefonie.
- Coś do sterowania: inteligentne wtyczki, światła lub cokolwiek, z czym Node-RED potrafi się komunikować. Na początek nie potrzebujesz żadnego sprzętu: Twój pierwszy przepływ tylko pokazuje polecenie w Node-RED.

## Kroki {#steps}

1. Utwórz i zweryfikuj konto.
2. Dodaj na tej stronie swoje pierwsze urządzenie.
3. Zainstaluj węzły Node-RED i zaloguj się na swoje konto.
4. Połącz Alexę albo Google Home, albo oba.
5. Zbuduj swój pierwszy przepływ i wypróbuj polecenie głosowe.

Każdy krok zajmuje kilka minut. Drugiego asystenta możesz dodać później w dowolnym momencie.
