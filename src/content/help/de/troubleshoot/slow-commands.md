---
title: Befehle sind langsam oder schlagen fehl
summary: Was der Bereich Aktivität unter Mein Konto zeigt und was Sie ändern können.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Mein Konto** hat einen Bereich **Aktivität** mit Ihren letzten 20 Befehlen und der Zeit, die ein durchschnittlicher Befehl in jedem Teil braucht. Befehle sollten innerhalb von 1 Sekunde beantwortet werden. Alexa wartet höchstens etwa 1,5 Sekunden und Google Home 2 Sekunden. Eine langsame und eine fehlgeschlagene Antwort haben daher oft dieselbe Ursache.

## Wo die Zeit vergeht {#parts}

Ein Befehl durchläuft drei Teile:

- **Alexa-Weiterleitung:** Der Alexa-Skill gibt den Befehl an diesen Dienst weiter. Dieser Wert ist geschätzt, und Google Home hat keine Weiterleitung.
- **Dieser Dienst:** Er gibt den Befehl an Node-RED weiter und sendet die Antwort zurück.
- **Ihr Node-RED und Gerät:** Von dem Moment, in dem der Befehl diesen Dienst verlässt, bis zur Antwort Ihres Flows. Ihre Internetverbindung, Ihr Flow und das Gerät gehören alle zu diesem Teil.

## Wenn die meiste Zeit in Node-RED vergeht {#node-red}

Das ist der übliche Fall.

1. **Auto Acknowledge:** Ist es eingeschaltet, antwortet der Node, sobald der Befehl ankommt. Ist es ausgeschaltet, wartet die Antwort auf Ihren Flow. Lesen Sie [Befehle bestätigen](/help/state/acknowledge).
2. **Langsame Schritte im Flow:** Ein Flow, der vor der Antwort auf das Gerät wartet oder einen anderen Dienst aufruft, verlängert jeden Befehl um diese Zeit. Antworten Sie zuerst und erledigen Sie danach den langsamen Teil.
3. **Verbindung:** Node-RED an einer ausgelasteten oder unzuverlässigen Verbindung oder auf einem Computer, der in den Ruhezustand geht, antwortet zu spät. Ein Raspberry Pi im WLAN mit eingeschaltetem Energiesparmodus ist ein häufiges Beispiel.

## Ergebnisse in der Liste {#results}

- **Keine rechtzeitige Antwort:** Der Node hat nicht geantwortet, bevor Alexa oder Google Home aufgehört haben zu warten. Prüfen Sie, ob am Node connected steht und ob Ihr Flow antwortet.
- **Zu spät beantwortet:** Eine Antwort kam, nachdem Alexa aufgehört hatte zu warten. Alexa hatte bereits gesagt, dass das Gerät nicht reagiert.
- **Node-RED offline:** Node-RED war nicht verbunden, als der Befehl ankam, daher hat der Dienst sofort geantwortet. Lesen Sie [Der Node zeigt „disconnected“](/help/troubleshoot/node-disconnected).
- **Keine Bridge hat dieses Gerät:** Node-RED ist online, aber keine Ihrer Bridges hat einen Node für dieses Gerät, daher hat der Dienst sofort geantwortet. Fügen Sie in Node-RED einen Node dafür hinzu oder löschen Sie das Gerät unter Meine Geräte.
- **Node-RED antwortet nicht:** Mehrere Befehle hintereinander blieben ohne Antwort, daher antwortet der Dienst einige Minuten lang sofort. Er versucht es einmal pro Minute erneut.
- **Gerät nicht gefunden:** Alexa oder Google Home haben nach einem Gerät gefragt, das nicht mehr unter Meine Geräte steht. Der Dienst teilt ihnen mit, dass es gelöscht wurde. Wenn Alexa es noch anzeigt, bitten Sie Alexa, nach Geräten zu suchen.
- **Node-RED-Fehler:** Ihr Flow hat geantwortet, dass der Befehl fehlgeschlagen ist.

## Wie lange es gespeichert wird {#history}

Die Tageszahlen werden 30 Tage lang gespeichert. Die letzten 20 Befehle werden nur im Arbeitsspeicher gehalten und beim Neustart des Dienstes gelöscht. Lesen Sie die [Datenschutzerklärung](/privacy#account-history).
