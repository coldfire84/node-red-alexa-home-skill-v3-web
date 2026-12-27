---
title: "Pomieszczenia i kody PIN (Google)"
summary: Podpowiedz Google Home pomieszczenie i wymagaj kodu PIN, zanim Google otworzy zamek drzwi.
order: 4
source: 1
contexts: device-form
related: devices/types, start/connect-google
---

## Podpowiedź pomieszczenia {#room}

**Podpowiedź pomieszczenia Google** w formularzu urządzenia proponuje pomieszczenie, np. *Kuchnia*, gdy Google Home dodaje urządzenie. Nadal możesz przenieść urządzenie do innego pomieszczenia w aplikacji Google Home. Alexa z tego nie korzysta: zamiast tego dodaj urządzenie do grupy w aplikacji Alexa.

## Kody PIN {#pin}

Włącz **Weryfikacja dwuetapowa Google Home** i ustaw kod PIN, aby Google pytał o niego przed wykonaniem polecenia na urządzeniu. Zamek, którym sterujesz przez Google, musi mieć kod PIN.

- Google pyta o kod zabezpieczający, a Ty podajesz PIN.
- Alexa nie używa tego kodu PIN. Kody głosowe dla zamków ustawisz w aplikacji Alexa.
- PIN zostaje na tej stronie: nie jest wysyłany do Google ani do Node-RED. Strona sprawdza go, gdy Google prosi o wykonanie polecenia.
