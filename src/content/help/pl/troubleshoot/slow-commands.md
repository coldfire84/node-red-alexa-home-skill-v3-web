---
title: "Polecenia działają wolno lub się nie udają"
summary: Co pokazuje sekcja Aktywność na stronie Moje konto i co zmienić.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

Na stronie **Moje konto** jest sekcja **Aktywność** z Twoimi ostatnimi 20 poleceniami i informacją, na co idzie czas przeciętnego polecenia. Polecenia powinny dostać odpowiedź w ciągu 1 sekundy. Alexa przestaje czekać po około 1,5 sekundy, a Google Home po 2 sekundach, więc wolna odpowiedź i nieudane polecenie często mają tę samą przyczynę.

## Na co idzie czas {#parts}

Polecenie przechodzi przez trzy części:

- **Przekaźnik Alexa:** umiejętność Alexa przekazuje polecenie do tej usługi. To wartość szacunkowa, a Google Home nie ma przekaźnika.
- **Ta usługa:** przekazuje polecenie do Node-RED i odsyła odpowiedź.
- **Twój Node-RED i urządzenie:** od chwili, gdy polecenie opuści tę usługę, do odpowiedzi Twojego przepływu. W tej części jest Twoje połączenie z internetem, Twój przepływ i urządzenie.

## Gdy najwięcej czasu zajmuje Node-RED {#node-red}

Tak jest zwykle.

1. **Auto Acknowledge:** gdy jest włączone, węzeł odpowiada od razu po nadejściu polecenia. Gdy jest wyłączone, odpowiedź czeka na Twój przepływ. Zobacz [potwierdzanie poleceń](/help/state/acknowledge).
2. **Wolne kroki w przepływie:** przepływ, który przed odpowiedzią czeka na urządzenie albo wywołuje inną usługę, dodaje ten czas do każdego polecenia. Najpierw odpowiedz, potem wykonaj wolną część.
3. **Połączenie:** Node-RED na obciążonym lub niestabilnym połączeniu albo na komputerze, który przechodzi w uśpienie, odpowiada za późno. Częsty przykład to Raspberry Pi na Wi-Fi z włączonym oszczędzaniem energii.

## Wyniki na liście {#results}

- **Brak odpowiedzi na czas:** węzeł nie odpowiedział, zanim Alexa lub Google Home przestały czekać. Sprawdź, czy węzeł pokazuje connected i czy Twój przepływ odpowiada.
- **Odpowiedź za późno:** odpowiedź przyszła, gdy Alexa już przestała czekać. Alexa powiedziała już wtedy, że urządzenie nie odpowiada.
- **Node-RED offline:** Node-RED nie był połączony, gdy przyszło polecenie, więc usługa odpowiedziała od razu. Zobacz [Węzeł pokazuje disconnected](/help/troubleshoot/node-disconnected).
- **Żaden bridge nie ma tego urządzenia:** Node-RED jest online, ale żaden z Twoich bridge'ów nie ma węzła dla tego urządzenia, więc usługa odpowiedziała od razu. Dodaj dla niego węzeł w Node-RED albo usuń urządzenie na stronie **Moje urządzenia**.
- **Node-RED nie odpowiada:** kilka poleceń z rzędu nie dostało odpowiedzi, więc przez kilka minut usługa odpowiada od razu. Ponawia próbę raz na minutę.
- **Nie znaleziono urządzenia:** Alexa lub Google Home poprosiły o urządzenie, którego nie ma już na stronie **Moje urządzenia**. Usługa informuje je, że zostało usunięte. Jeśli Alexa nadal je pokazuje, poproś Alexę o wykrycie urządzeń.
- **Błąd Node-RED:** Twój przepływ odpowiedział, że polecenie się nie powiodło.

## Jak długo są przechowywane {#history}

Dzienne liczniki są przechowywane przez 30 dni. Ostatnie 20 poleceń jest przechowywanych tylko w pamięci i usuwanych po ponownym uruchomieniu usługi. Zobacz [politykę prywatności](/privacy#account-history).
