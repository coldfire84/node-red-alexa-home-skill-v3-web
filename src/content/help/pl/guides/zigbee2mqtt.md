---
title: Zigbee2MQTT
summary: Używaj Alexy i Google Home z urządzeniami Zigbee obsługiwanymi przez Zigbee2MQTT, za pomocą węzłów MQTT w Node-RED.
order: 2
source: 2
related: guides/mqtt-tasmota, guides/home-assistant, recipes/lights
---

[Zigbee2MQTT](https://www.zigbee2mqtt.io/) udostępnia każde urządzenie Zigbee w Twoim domowym brokerze MQTT. Node-RED łączy się z tym samym brokerem, więc przepływ może zamienić polecenie głosowe w wiadomość Zigbee2MQTT, a aktualizacje urządzenia w stan dla aplikacji Alexa i Google.

```note
Zigbee2MQTT i Twoje urządzenia komunikują się tylko z Twoim własnym brokerem. Węzły Node-RED to jedyna część, która łączy się z tą usługą.
```

## Czego potrzebujesz {#need}

- Działający Zigbee2MQTT połączony z brokerem w Twojej sieci domowej (konfigurację brokera opisuje [Urządzenia MQTT i Tasmota](/help/guides/mqtt-tasmota)).
- Węzły tej usługi w Node-RED: zobacz [Zainstaluj węzły Node-RED](/help/start/install-nodes).
- Urządzenie na tej stronie dla każdego urządzenia Zigbee, którym chcesz sterować, z nazwą, którą będziesz wypowiadać. W tym przewodniku używamy typu Światło/ żarówka z interfejsami Zasilanie i Jasność.

## Jak działa przepływ {#shape}

```diagram
voice | Mówisz | „Alexa, set [[device]] to 40 percent”
workflow | Węzeł Twojego urządzenia | Wysyła msg.command SetBrightness i msg.payload 40
gear | Funkcja | Tworzy wiadomość dla Zigbee2MQTT
broker | mqtt out | Publikuje ją w `zigbee2mqtt/[[topic]]/set`
light-bulb | Zigbee2MQTT | Ustawia światło, a potem zgłasza jego nowy stan
```

Dolny rząd przepływu nasłuchuje na własnym temacie światła. Za każdym razem, gdy Zigbee2MQTT zgłasza stan światła, także po użyciu jego przełącznika, przepływ wysyła nowy stan do węzła stanu.

## Węzły {#nodes}

- **alexa-smart-home-v3**: odbiera polecenia dla Twojego urządzenia.
- **function** (Polecenie do Zigbee2MQTT): zamienia każde polecenie w wiadomość JSON dla tematu `zigbee2mqtt/[[topic]]/set`.
- **mqtt out**: publikuje ją w Twoim brokerze.
- **mqtt in**: nasłuchuje na temacie światła, z wyjściem ustawionym na przetworzony obiekt JSON.
- **function** (Stan z Zigbee2MQTT): zamienia raport na `power` i `brightness`.
- **alexa-smart-home-v3-state**: wysyła ten stan do Alexy i Google.

## Przepływ {#flow}

```flow zigbee2mqtt
```

## Import {#import}

1. Wybierz **Kopiuj przepływ**, a potem w Node-RED otwórz menu główne i wybierz **Import**. Wklej przepływ i wybierz **Import**.
2. Kliknij dwukrotnie każdy węzeł **alexa-smart-home-v3** (i jego węzeł stanu), wybierz swoje konto i urządzenie, a potem wybierz **Done**.
3. W obu węzłach MQTT wybierz swój broker. Przepływ używa tematu [[topic]], utworzonego z nazwy Twojego urządzenia. Zigbee2MQTT używa zamiast tego przyjaznej nazwy (friendly name) urządzenia. Jeśli te dwie nazwy się różnią, zmień nazwę w pierwszej funkcji i w węźle **mqtt in**.
4. Wybierz **Deploy**. Pod węzłem urządzenia widać **connected**.

## Wypróbuj {#example}

Powiedz „Alexa, set [[device]] to 40 percent”.

1. Węzeł urządzenia wysyła `msg.command` `SetBrightness` z `msg.payload` `40`.
2. Funkcja wysyła to do tematu `zigbee2mqtt/[[topic]]/set`:

```json
{ "state": "ON", "brightness": 102 }
```

3. Zigbee2MQTT ustawia światło i publikuje jego stan w `zigbee2mqtt/[[topic]]`, na przykład `{ "state": "ON", "brightness": 102, "linkquality": 120 }`.
4. Druga funkcja wysyła `{ "power": "ON", "brightness": 40 }` do węzła stanu, a aplikacje Alexa i Google pokazują światło włączone na 40%.

```check
Otwórz pasek boczny debugowania i dodaj węzeł **debug** za węzłem **mqtt in**. Każda zmiana światła pojawi się tam. Jeśli nic nie dociera, sprawdź przyjazną nazwę i to, czy oba węzły MQTT używają tego samego brokera co Zigbee2MQTT.
```

## Inne urządzenia Zigbee {#other}

Ten sam przepływ działa dla wtyczek, czujników i rolet, jeśli zmienisz obie funkcje. Zigbee2MQTT wymienia właściwości każdego urządzenia na jego stronie we frontendzie Zigbee2MQTT, w sekcji **Exposes**. W [wiadomościach stanu](/help/reference/state-messages) znajdziesz nazwy, które przyjmuje węzeł stanu.
