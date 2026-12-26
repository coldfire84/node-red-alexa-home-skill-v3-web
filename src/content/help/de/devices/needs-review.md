---
title: "„Prüfen“: was es bedeutet und wie Sie es beheben"
summary: Geräte, die vor den aktuellen Prüfungen gespeichert wurden, brauchen eventuell eine Änderung. Hier stehen jedes Problem und seine Lösung.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Eine Markierung **Prüfen** neben einem Gerät unter **Meine Geräte** bedeutet, dass das Gerät gespeichert wurde, bevor die Website Geräte so geprüft hat wie heute. Die meisten dieser Geräte funktionieren weiter. Manche Probleme halten ein Gerät von Alexa fern, bis Sie sie beheben.

Wählen Sie die Markierung, um das Formular des Geräts bei seiner Liste der Probleme zu öffnen. Sie können andere Änderungen speichern und die Probleme beheben, wann es Ihnen passt.

## Name {#friendlyName}

**Auswirkung:** Ein Name mit anderen Satzzeichen als Apostrophen (zum Beispiel *Licht #2*) erreicht Alexa möglicherweise gar nicht, und das Gerät fehlt in der Alexa App.

**Lösung:** Benennen Sie es um und verwenden Sie nur Buchstaben, Ziffern, Leerzeichen und Apostrophe. Verwenden Sie danach den neuen Namen mit Alexa und passen Sie Routinen an. Siehe [Geräte benennen](/help/devices/naming).

## Beschreibung {#description}

**Auswirkung:** Alexa braucht eine Beschreibung mit 1 bis 128 Zeichen. Bis Sie das beheben, erhält Alexa eine gekürzte Beschreibung, oder „Device controlled by Node-RED“, wenn keine vorhanden ist.

**Lösung:** Geben Sie eine kurze Beschreibung ein, etwa *Lampe am Sofa*.

## Gerätetyp {#displayCategories}

**Auswirkung:** Bis Sie das beheben, wird Alexa mitgeteilt, das Gerät sei vom Typ **Erweitert/Sonstiges**, einem Typ, den Google nicht unterstützt.

**Lösung:** Wählen Sie den passendsten Typ aus der Liste.

## Schnittstellen {#capabilities}

**Auswirkung:** Eine Schnittstelle, die die Website nicht kennt, bewirkt nichts; ein Gerät braucht mindestens eine, die sie kennt.

**Lösung:** Wählen Sie mindestens eine Schnittstelle aus der Liste.

## Thermostatmodi {#thermostatModes}

**Auswirkung:** Solange weder Heizen noch Kühlen gewählt ist, wird Alexa mitgeteilt, das Thermostat habe den Modus Heizen.

**Lösung:** Wählen Sie Heizen, Kühlen oder beides.

## Temperaturskala {#temperatureScale}

**Auswirkung:** Solange keine Skala festgelegt ist, wird Alexa und Google Celsius mitgeteilt.

**Lösung:** Wählen Sie Celsius oder Fahrenheit.

## Temperaturbereich {#temperatureRange}

**Auswirkung:** Alexa und Google lehnen anhand dieses Bereichs Einstellungen außerhalb davon ab. Ein Mindestwert über dem Höchstwert sorgt deshalb dafür, dass es nicht funktioniert.

**Lösung:** Geben Sie einen Mindestwert unter dem Höchstwert ein, oder lassen Sie beide Felder leer.

## Farbtemperaturbereich {#colorTemperatureRange}

**Auswirkung:** Der Bereich sagt Alexa und Google, welche Weißtöne das Licht darstellen kann. Die Weißtöne von Alexa reichen von 2200 (Warmweiß) bis 7000 (Kaltweiß).

**Lösung:** Geben Sie ganze Zahlen von 1000 bis 10000 ein, den Mindestwert unter dem Höchstwert.

## Prüfen, ob es geklappt hat {#check}

Nach dem Speichern verschwindet die Markierung, und das Gerät wird innerhalb weniger Sekunden erneut an Alexa und Google gesendet.
