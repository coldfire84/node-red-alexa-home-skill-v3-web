---
title: "Węzeł pokazuje disconnected"
summary: Gdy Node-RED nie może połączyć się z usługą.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Węzły Node-RED łączą się z usługą za pomocą Twojej nazwy użytkownika i hasła, przez szyfrowane połączenie.

1. **Konto zweryfikowane?** Węzły nie mogą się połączyć, dopóki Twój adres e-mail nie zostanie zweryfikowany.
2. **Nazwa użytkownika i hasło:** kliknij dwukrotnie węzeł, otwórz konto przyciskiem z ołówkiem i wpisz je ponownie. Jeśli zmieniłeś hasło na tej stronie, wpisz tutaj nowe.
3. **Nazwy hostów:** **MQTT Hostname** i **Web API Hostname** zostaw bez zmian.
4. **Sieć:** Node-RED musi mieć dostęp do internetu na porcie 8883 (MQTT przez TLS) i 443 (HTTPS). Jeśli port 8883 jest zablokowany, węzły w wersji 0.4.68 przechodzą na port 1883 bez szyfrowania; aby połączenie pozostało szyfrowane, odblokuj 8883 i zablokuj 1883.
5. **Sprawdź hasło:** otwórz [/api/v1/devices](/api/v1/devices) w przeglądarce i zaloguj się nazwą użytkownika i hasłem. Powinna pojawić się strona z tekstem o Twoich urządzeniach. Jeśli pojawi się błąd, [zresetuj hasło](/lost-password).

Log Node-RED pokazuje, co robią węzły, łącznie z ich wersją: zobacz [prośba o pomoc](/help/troubleshoot/asking-for-help).
