---
title: Kommandon är långsamma eller misslyckas
summary: Vad avsnittet Aktivitet i Mitt konto visar och vad du kan ändra.
order: 8
source: 2
contexts: troubleshoot
related: troubleshoot/not-responding, troubleshoot/node-disconnected, state/acknowledge
---

**Mitt konto** har ett avsnitt **Aktivitet** med dina senaste 20 kommandon och var tiden går för ett genomsnittligt kommando. Kommandon bör besvaras inom 1 sekund. Alexa slutar vänta efter ungefär 1,5 sekunder och Google Home efter 2 sekunder, så ett långsamt svar och ett misslyckat har ofta samma orsak.

## Var tiden går {#parts}

Ett kommando passerar tre delar:

- **Alexa-vidarebefordran:** Alexa-skillen skickar kommandot vidare till den här tjänsten. Det är en uppskattning, och Google Home har ingen vidarebefordran.
- **Den här tjänsten:** skickar kommandot vidare till Node-RED och skickar tillbaka svaret.
- **Din Node-RED och enheten:** från att kommandot lämnar den här tjänsten till att ditt flöde svarar. Din internetanslutning, ditt flöde och enheten ingår alla i den här delen.

## När det mesta av tiden går åt i Node-RED {#node-red}

Det här är det vanliga fallet.

1. **Auto Acknowledge:** när den är på svarar noden så fort kommandot kommer. När den är av väntar svaret på ditt flöde. Se [bekräfta kommandon](/help/state/acknowledge).
2. **Långsamma steg i flödet:** ett flöde som väntar på enheten, eller anropar en annan tjänst, innan det svarar lägger till den tiden på varje kommando. Svara först och gör sedan den långsamma delen.
3. **Anslutning:** Node-RED på en belastad eller opålitlig anslutning, eller på en dator som går i viloläge, svarar för sent. En Raspberry Pi på Wi-Fi med energisparläge på är ett vanligt exempel.

## Resultat i listan {#results}

- **Inget svar i tid:** noden svarade inte innan Alexa eller Google Home slutade vänta. Kontrollera att noden visar connected och att ditt flöde svarar.
- **Svarade för sent:** ett svar kom efter att Alexa hade slutat vänta. Alexa hade redan sagt att enheten inte svarar.
- **Node-RED offline:** Node-RED var inte anslutet när kommandot kom, så tjänsten svarade direkt. Se [Noden visar disconnected](/help/troubleshoot/node-disconnected).
- **Ingen bridge har den här enheten:** Node-RED är online, men ingen av dina bridger har en nod för den här enheten, så tjänsten svarade direkt. Lägg till en nod för den i Node-RED, eller radera enheten i **Mina enheter**.
- **Node-RED svarar inte:** flera kommandon i rad fick inget svar, så tjänsten svarar direkt i några minuter. Den försöker igen en gång i minuten.
- **Enheten hittades inte:** Alexa eller Google Home frågade efter en enhet som inte längre finns i **Mina enheter**. Tjänsten talar om för dem att den har raderats. Om Alexa fortfarande visar den ber du Alexa att söka efter enheter.
- **Fel i Node-RED:** ditt flöde svarade att kommandot misslyckades.

## Hur länge det sparas {#history}

De dagliga antalen sparas i 30 dagar. De senaste 20 kommandona sparas bara i minnet och rensas när tjänsten startas om. Se [integritetspolicyn](/privacy#account-history).
