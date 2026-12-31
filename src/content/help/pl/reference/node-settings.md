---
title: "Ustawienia węzłów"
summary: Ustawienia węzłów konta, poleceń, stanu i odpowiedzi.
order: 3
source: 2
related: start/install-nodes, state/acknowledge
---

Pakiet `node-red-contrib-alexa-smart-home` dodaje cztery węzły. Ta strona opisuje wersję 0.5.0, która wymaga Node-RED 4.1 lub nowszego i Node.js 22.9 lub nowszego. Okno edycji każdego węzła pokazuje wersję na dole.

| Węzeł | Co robi | Ustawienia |
|---|---|---|
| Account (konfiguracyjny) | Loguje się do usługi | Username, Password, MQTT Hostname i Web API Hostname (zostaw bez zmian) |
| alexa-smart-home-v3 | Przekazuje do Twojego przepływu każde polecenie dla urządzenia | Account, Device, Auto Acknowledge, Topic (kopiowane do `msg.topic`) |
| alexa-smart-home-v3-state | Raportuje stan urządzenia | Account, Device |
| alexa-smart-home-v3-resp | Odpowiada na polecenie, gdy Auto Acknowledge jest wyłączone | brak |

- Dodaj konto raz i używaj go w każdym przepływie.
- W ustawieniach konta **Check account** sprawdza nazwę użytkownika i hasło przed wdrożeniem. Pokazuje, ile urządzeń ma konto, albo dlaczego logowanie się nie udało.
- Używaj jednego węzła poleceń i jednego węzła stanu na urządzenie.
- Lista **Device** wczytuje się, gdy wybierzesz konto. Gdy dodasz urządzenie na tej stronie, użyj przycisku odświeżania obok listy, aby je zobaczyć.
- Pod każdym węzłem widać **connected** lub **disconnected**.

Wersja 0.5.0 nie ma ustawienia Context Store ani ustawienia, by wysyłać stan tylko dla urządzeń z listy. Węzły trzymają w pamięci ostatni stan każdego urządzenia i wysyłają stan tylko dla urządzeń z Twojego konta. Przepływy utworzone w starszych wersjach nadal działają.
