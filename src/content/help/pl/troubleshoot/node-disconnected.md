---
title: "Węzeł pokazuje disconnected"
summary: Gdy Node-RED nie może połączyć się z usługą.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Węzły Node-RED łączą się z usługą za pomocą Twojej nazwy użytkownika i hasła, przez szyfrowane połączenie.

1. **Konto zweryfikowane?** Węzły nie mogą się połączyć, dopóki Twój adres e-mail nie zostanie zweryfikowany.
2. **Nazwa użytkownika i hasło:** kliknij dwukrotnie węzeł, otwórz konto przyciskiem z ołówkiem i wybierz **Check account**. Pokaże, czy nazwa użytkownika i hasło działają i ile urządzeń ma konto. Jeśli zmieniłeś hasło na tej stronie, wpisz tutaj nowe.
3. **Nazwy hostów:** **MQTT Hostname** i **Web API Hostname** zostaw bez zmian.
4. **Sieć:** Node-RED musi mieć dostęp do internetu na porcie 8883 (MQTT przez TLS) i 443 (HTTPS). Węzły w wersji 0.5.0 używają tylko portu 8883 i sprawdzają certyfikat serwera. Jeśli port 8883 jest zablokowany, węzły nie mogą się połączyć. Starsze wersje przechodziły na port 1883 bez szyfrowania, a 0.5.0 nigdy tego nie robi.
5. **Wersje:** węzły w wersji 0.5.0 wymagają Node-RED 4.1 lub nowszego i Node.js 22.9 lub nowszego. Przy starszych wersjach zostań przy wersji 0.4.
6. **Sprawdź hasło:** otwórz [/api/v1/devices](/api/v1/devices) w przeglądarce i zaloguj się nazwą użytkownika i hasłem. Powinna pojawić się strona z tekstem o Twoich urządzeniach. Jeśli pojawi się błąd, [zresetuj hasło](/lost-password).

Jeśli usługa odrzuci połączenie, węzeł pokazuje pod spodem powód, np. „refused: not authorized”. Log Node-RED pokazuje, co robią węzły, łącznie z ich wersją, gdy się łączą. Zobacz [prośba o pomoc](/help/troubleshoot/asking-for-help).
