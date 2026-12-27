---
title: "Przenosiny z innej usługi"
summary: Uruchom tę usługę obok innej, a potem przenieś do niej swoje urządzenia.
order: 4
source: 1
related: start/how-it-works
---

Węzły tej usługi i węzły innych podobnych usług mogą działać obok siebie, więc możesz wszystko przetestować przed przenosinami.

1. Załóż tutaj konto i przejdź przez [Pierwsze kroki](/help/start).
2. Dodaj tutaj swoje urządzenia. Dopóki działają obie usługi, nadaj urządzeniom różne nazwy, żeby Alexa wiedziała, o które Ci chodzi.
3. Sprawdź swoje przepływy: ta usługa wysyła `msg.command` i `msg.payload` (zobacz [wiadomości](/help/reference/messages)), węzły odpowiedzi używają `msg.acknowledge`, a węzły stanu oczekują `msg.payload.state`.
4. Zastąp węzły innej usługi tymi węzłami, a potem usuń urządzenia z tamtej usługi i z aplikacji Alexa.

Usługi nie współdzielą danych: potrzebujesz tutaj nowego konta i ponownie zdefiniowanych urządzeń.
