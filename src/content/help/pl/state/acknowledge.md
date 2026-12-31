---
title: "Potwierdzanie poleceń"
summary: Przekaż Alexie i Google, czy polecenie się udało, zamiast zakładać, że tak.
order: 2
source: 2
related: state/report-state, reference/node-settings
---

Każdy węzeł **alexa-smart-home-v3** ma po dodaniu włączone **Auto Acknowledge**. Węzeł od razu informuje wtedy Alexę lub Google, że polecenie się udało. To właściwe ustawienie dla prawie każdego przepływu.

## Najpierw sprawdź {#manual}

Jeśli chcesz sprawdzić, czy urządzenie naprawdę zrobiło to, o co je poproszono (np. brama garażowa), wyłącz **Auto Acknowledge** i odpowiadaj sam:

1. Przepuść wiadomość z węzła **alexa-smart-home-v3** przez własne węzły. Zachowaj oryginalną wiadomość: jej ukryte pola (`msg._messageId`, `msg._endpointId`, `msg._confId`) identyfikują polecenie.
2. Ustaw `msg.acknowledge` na `true`, jeśli się udało, lub na `false`, jeśli nie.
3. Wyślij ją do węzła **alexa-smart-home-v3-resp**.

```warning
Odpowiedz w ciągu 1 sekundy od polecenia. Alexa przestaje czekać po około 1,5 sekundy, a Google po 2 sekundach, i wtedy mówi, że urządzenie nie odpowiada. Węzeł odpowiedzi, który dostanie spóźnioną odpowiedź, pokazuje ostrzeżenie w Node-RED.
```

Przy wyłączonym Auto Acknowledge wiadomości przychodzą z `msg.acknowledge` ustawionym na `false`. Ustaw je na `true`, zanim trafią też do węzła stanu, bo inaczej ich stan nie zostanie zgłoszony.
