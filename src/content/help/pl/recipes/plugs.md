---
title: "Wtyczki i przełączniki: włączanie i wyłączanie"
summary: Steruj inteligentną wtyczką lub przełącznikiem i utrzymuj poprawny stan w aplikacjach, gdy ktoś naciśnie przycisk.
order: 3
source: 1
related: state/report-state, guides/mqtt-tasmota
device: PowerController
---

**Typ urządzenia:** Inteligentna wtyczka/ gniazdko lub Inteligentny przełącznik. **Interfejs:** Zasilanie. Działa z Alexą i Google. Włącz dla urządzenia **Raportuj stan**.

## Co możesz powiedzieć {#say}

```say
„Alexa, turn off [[device]]”
„Hey Google, włącz [[device]]”
```

## Przepływ {#flow}

Górny rząd wysyła polecenia do wtyczki. Dolny rząd nasłuchuje raportów samej wtyczki, więc gdy ktoś naciśnie przycisk na wtyczce, Alexa i Google też pokażą nowy stan. Nazywa się to aktualizacją poza pasmem (out-of-band).

```flow plugs
```

## Import {#import}

1. Wybierz **Kopiuj przepływ**, a potem w Node-RED otwórz menu główne i wybierz **Import**. Wklej przepływ i wybierz **Import**.
2. Kliknij dwukrotnie każdy węzeł **alexa-smart-home-v3** (i jego węzeł stanu), wybierz swoje konto i urządzenie, a potem wybierz **Done**.
3. W obu węzłach MQTT wybierz swój broker MQTT. Przepływ używa tematu Tasmoty [[topic]], utworzonego z nazwy Twojego urządzenia. Jeśli Twoja wtyczka używa innego tematu, zmień go w funkcji i w węźle **mqtt in**.
4. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Co dociera do Twojego przepływu {#messages}

| Mówisz | msg.command | msg.payload |
|---|---|---|
| „turn on” | `TurnOn` | `"ON"` |
| „turn off” | `TurnOff` | `"OFF"` |
