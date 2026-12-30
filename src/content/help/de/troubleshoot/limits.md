---
title: Sie haben eine Grenze erreicht
summary: Die Grenzen pro Konto und Gerät, und wann sie zurückgesetzt werden.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Grenzen schützen den Dienst und halten ihn für alle schnell und zuverlässig. Im täglichen Gebrauch erreichen Sie sie sehr wahrscheinlich nicht. Beim Testen können Sie sie erreichen.

| Was | Grenze |
|---|---|
| Geräte pro Konto | 300, so viele, wie Alexa erlaubt |
| Statusabfragen von Alexa (zum Beispiel ein in der Alexa App geöffnetes Gerät) | 250 pro Gerät und Stunde |
| Anfragen von Google (Befehle und Status) | 1.000 pro Konto und Stunde |
| Verknüpfen des Alexa Skills | 20 pro Konto und Stunde |

Befehle zählen nicht zur Grenze für Statusabfragen von Alexa. Anmeldung, Registrierung und andere Seiten haben zum Schutz vor Missbrauch ebenfalls Grenzen pro Adresse.

## Wenn Sie eine erreichen {#reached}

- **Statusabfragen von Alexa:** Die Alexa App kann den Status dieses Geräts erst nach Ablauf der Stunde anzeigen. Die Debug-Seitenleiste von Node-RED zeigt eine Warnung. Lassen Sie die Alexa App nicht lange bei einem Gerät geöffnet.
- **Anfragen von Google:** Google wird bis zum Ablauf der Stunde abgewiesen.
- **Verknüpfen:** Warten Sie eine Stunde, bevor Sie erneut verknüpfen.

Grenzen können sich ohne Ankündigung ändern.
