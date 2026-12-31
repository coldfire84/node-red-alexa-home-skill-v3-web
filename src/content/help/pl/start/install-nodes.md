---
title: Zainstaluj węzły Node-RED
summary: Dodaj węzły do Node-RED i zaloguj się na swoje konto.
order: 4
step: 3
source: 2
contexts: linking
---

## Instalacja {#install}

1. W Node-RED otwórz menu główne (trzy kreski w prawym górnym rogu) i wybierz **Manage palette**.
2. Otwórz kartę **Install** i wyszukaj `node-red-contrib-alexa-smart-home`.
3. Wybierz **Install**. Węzły pojawią się w palecie, w grupie **alexa**.

![Paleta Node-RED: wyszukiwanie i instalowanie węzłów](/static/help/install-nodes.webp)

## Logowanie {#sign-in}

1. Przeciągnij węzeł **alexa-smart-home-v3** na obszar roboczy i kliknij go dwukrotnie.
2. Obok pola **Account** wybierz przycisk z ołówkiem, aby dodać konto.
3. Wpisz swoją nazwę użytkownika [[username]] i hasło do tej strony, a następnie wybierz **Add**.
4. Wybierz swoje urządzenie z listy **Device**. Jeśli dodałeś je przed chwilą, użyj przycisku odświeżania obok listy.
5. Wybierz **Done**, a potem **Deploy**.

![Ustawienia konta w węźle, z polami nazwy użytkownika i hasła](/static/help/account-config.webp)

```tip
Zostaw **MQTT Hostname** i **Web API Hostname** bez zmian. Konto dodajesz raz i używasz go w każdym przepływie.
```

## Sprawdź, czy działa {#check}

Pod węzłem widać zieloną kropkę i napis **connected**. Jeśli widzisz **disconnected**, zajrzyj do [Węzeł pokazuje disconnected](/help/troubleshoot/node-disconnected).

## Aktualizacja {#update}

1. W Node-RED otwórz menu główne i wybierz **Manage palette**.
2. Na karcie **Nodes** znajdź `node-red-contrib-alexa-smart-home` i wybierz **update to** z numerem nowej wersji.
3. Uruchom ponownie Node-RED, gdy o to poprosi. Nowa wersja działa po ponownym uruchomieniu.

Gdy Node-RED połączy się ponownie, na stronie **Moje urządzenia** w kolumnie **Dodatek** pojawi się nowa wersja.
