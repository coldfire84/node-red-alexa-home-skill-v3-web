---
title: Twój pierwszy przepływ
summary: Zobacz, jak polecenie głosowe dociera do Node-RED. Inteligentne urządzenia nie są potrzebne.
order: 7
step: 5
source: 1
---

Ten przepływ pokazuje każde polecenie na pasku bocznym debugowania w Node-RED, dzięki czemu możesz wszystko przetestować, zanim podłączysz prawdziwe urządzenia.

```flow first-flow
```

## Import {#import}

1. Wybierz powyżej **Kopiuj przepływ**.
2. W Node-RED otwórz menu główne i wybierz **Import**.
3. Wklej przepływ i wybierz **Import**, a następnie kliknij obszar roboczy, aby go umieścić.
4. Kliknij dwukrotnie węzeł **alexa-smart-home-v3**, wybierz swoje konto i urządzenie, a potem wybierz **Done**.
5. Wybierz **Deploy**.

## Wypróbuj {#try}

1. Otwórz pasek boczny debugowania w Node-RED (ikona robaka w prawym górnym rogu).
2. Powiedz „Alexa, turn on [[device]]” lub „Hey Google, włącz [[device]]”.
3. Na pasku bocznym pojawi się wiadomość, w której `msg.command` ma wartość `TurnOn`, a `msg.payload` ma wartość `"ON"`.

```check
Masz działające polecenie głosowe. Teraz zastąp węzeł debug czymś, co steruje prawdziwym urządzeniem: [przepisy na przepływy](/help/recipes) pokazują, jak to zrobić.
```

Jeśli nic nie dociera, zajrzyj do [Alexa mówi, że urządzenie nie odpowiada](/help/troubleshoot/not-responding).
