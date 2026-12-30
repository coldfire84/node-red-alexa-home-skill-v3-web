---
title: "Alexa mówi, że urządzenie nie odpowiada"
summary: Kontrole po kolei, dla jednego urządzenia lub dla wszystkich.
order: 1
source: 2
contexts: troubleshoot
related: troubleshoot/node-disconnected, state/acknowledge, troubleshoot/limits
---

Najpierw zawęź problem.

- **Przestały działać wszystkie urządzenia?** Zacznij od kontroli od 1 do 3, które dotyczą konta i połączenia Node-RED.
- **Jedno urządzenie?** Zacznij od kontroli od 4 do 6, które dotyczą przepływu tego urządzenia.
- **Nigdy nie działało?** Przejdź jeszcze raz przez [Pierwsze kroki](/help/start), od początku.

## 1. Czy węzeł jest połączony? {#connected}

W Node-RED spójrz pod dowolny węzeł **alexa-smart-home-v3**. Powinien pokazywać **connected** z zieloną kropką. Jeśli nie, zobacz [Węzeł pokazuje disconnected](/help/troubleshoot/node-disconnected).

## 2. Czy polecenie dociera do Node-RED? {#debug}

Dodaj węzeł **debug** za węzłem **alexa-smart-home-v3** urządzenia, ustaw go na pokazywanie całej wiadomości i wykonaj deploy. Wydaj polecenie głosowe jeszcze raz i obserwuj pasek boczny debugowania.

- Jeśli wiadomość dociera, usługa i węzeł działają. Przejdź do kontroli 4.
- Jeśli żadna wiadomość nie dociera, przejdź do kontroli 3.

## 3. Czy konto jest połączone? {#linked}

Otwórz aplikację Alexa lub Google Home i sprawdź, czy skill lub usługa jest nadal połączona. Jeśli zmieniłeś hasło lub usunąłeś połączenia, połącz ponownie: [Połącz Alexę](/help/start/connect-alexa) lub [Połącz Google Home](/help/start/connect-google).

## 4. Czy węzeł potwierdza polecenie? {#acknowledge}

Przy wyłączonym **Auto Acknowledge** Twój przepływ musi odpowiedzieć w ciągu 2 sekund, inaczej Alexa powie, że urządzenie nie odpowiada. Włącz je z powrotem albo zobacz [potwierdzanie poleceń](/help/state/acknowledge).

## 5. Czy Raportuj stan jest włączone, a stan nie jest wysyłany? {#report-state}

Jeśli **Raportuj stan** jest włączone, ale Twój przepływ nigdy nie wysyła stanu, Alexa może pokazywać urządzenie jako nieodpowiadające. Wysyłaj stan albo wyłącz Raportuj stan. Zobacz [raportowanie stanu](/help/state/report-state).

## 6. Czy zmieniono nazwę lub ustawienia urządzenia? {#renamed}

Alexa używa nowej nazwy kilka sekund po zapisaniu. Sprawdź, czy nazwa, którą wypowiadasz, zgadza się z nazwą w **Moje urządzenia**, i zaktualizuj rutyny, które używały starej.

## Nadal nie działa? {#still}

Sprawdź, czy nie osiągnięto [limitu](/help/troubleshoot/limits), a potem zobacz [prośba o pomoc](/help/troubleshoot/asking-for-help).
