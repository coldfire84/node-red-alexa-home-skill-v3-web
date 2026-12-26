---
title: Von einem anderen Dienst wechseln
summary: Betreiben Sie diesen Dienst parallel zu einem anderen und ziehen Sie dann Ihre Geräte um.
order: 4
source: 1
related: start/how-it-works
---

Die Nodes dieses Dienstes und die anderer ähnlicher Dienste können nebeneinander laufen. So können Sie testen, bevor Sie wechseln.

1. Erstellen Sie hier ein Konto und folgen Sie [Erste Schritte](/help/start).
2. Fügen Sie Ihre Geräte hier hinzu. Solange beide Dienste laufen, geben Sie ihnen unterschiedliche Namen, damit Alexa weiß, welches Gerät Sie meinen.
3. Prüfen Sie Ihre Flows: Dieser Dienst sendet `msg.command` und `msg.payload` (siehe [Nachrichten](/help/reference/messages)), Antwort-Nodes verwenden `msg.acknowledge`, und Status-Nodes erwarten `msg.payload.state`.
4. Ersetzen Sie die Nodes des anderen Dienstes durch diese und entfernen Sie dann die Geräte aus dem anderen Dienst und aus der Alexa App.

Die Dienste teilen keine Daten: Sie brauchen hier ein neues Konto und müssen Ihre Geräte neu anlegen.
