---
title: "Ustawienia węzłów"
summary: Ustawienia węzłów konta, poleceń, stanu i odpowiedzi.
order: 3
source: 1
related: start/install-nodes, state/acknowledge
---

Pakiet `node-red-contrib-alexa-smart-home` dodaje cztery węzły. Ta strona opisuje wersję 0.4.68.

| Węzeł | Co robi | Ustawienia |
|---|---|---|
| Account (konfiguracyjny) | Loguje się do usługi | Username, Password, MQTT Hostname i Web API Hostname (zostaw bez zmian), Context Store (magazyn w pamięci) |
| alexa-smart-home-v3 | Przekazuje do Twojego przepływu każde polecenie dla urządzenia | Account, Device, Auto Acknowledge |
| alexa-smart-home-v3-state | Raportuje stan urządzenia | Account, Device |
| alexa-smart-home-v3-resp | Odpowiada na polecenie, gdy Auto Acknowledge jest wyłączone | brak |

- Dodaj konto raz i używaj go w każdym przepływie.
- Używaj jednego węzła poleceń i jednego węzła stanu na urządzenie.
- Gdy dodasz urządzenie na tej stronie, użyj przycisku odświeżania obok listy **Device**, aby je zobaczyć.
- Pod każdym węzłem widać **connected** lub **disconnected**.
