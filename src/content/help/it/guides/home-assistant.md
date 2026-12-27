---
title: Home Assistant
summary: Usa Alexa e Google Home con i dispositivi che controlli già in Home Assistant, tramite Node-RED e i suoi nodi Home Assistant.
order: 3
source: 1
related: guides/zigbee2mqtt, guides/mqtt-tasmota, state/report-state
---

Se i tuoi dispositivi funzionano già in [Home Assistant](https://www.home-assistant.io/), Node-RED può passare loro i comandi vocali. Node-RED sta nel mezzo: il nodo di questo servizio riceve un comando e un nodo Home Assistant lo esegue. Home Assistant non si connette direttamente a questo servizio.

```note
Aggiungi comunque ogni dispositivo in **I miei dispositivi** su questo sito, con il nome che pronuncerai. Il flow collega quel dispositivo a un'entità di Home Assistant, ad esempio `light.lounge_lamp`.
```

## Cosa ti serve {#need}

- Node-RED con i nodi Home Assistant. Il modo più semplice è l'add-on Node-RED di Home Assistant, che ha già la connessione a Home Assistant configurata. Se Node-RED gira altrove, installa `node-red-contrib-home-assistant-websocket` dalla palette, poi inserisci l'indirizzo del tuo Home Assistant e un token di accesso a lunga durata nelle impostazioni del suo server.
- I nodi di questo servizio nello stesso Node-RED: vedi [Installa i nodi Node-RED](/help/start/install-nodes).
- Un dispositivo su questo sito per ogni entità che vuoi controllare. Questa guida usa un dispositivo Luce/ lampadina con Accensione e Luminosità.

## Come funziona il flow {#shape}

```diagram
voice | Tu parli | "Hey Google, imposta [[device|Lampada del soggiorno]] al 40 percento"
workflow | Il nodo del tuo dispositivo | Invia msg.command SetBrightness e msg.payload 40
gear | Una function | Sceglie l'azione di Home Assistant e i suoi dati
house | Nodo Action | Richiama light.turn_on sull'entità in Home Assistant
light-bulb | Nodo Events: state | Vede cambiare l'entità e ne rimanda indietro lo stato
```

Il flow ha due righe. La riga in alto porta i comandi a Home Assistant. La riga in basso osserva l'entità, così le app Alexa e Google mostrano anche le modifiche fatte in Home Assistant o dall'interruttore.

## I nodi {#nodes}

- **alexa-smart-home-v3**: riceve i comandi per il tuo dispositivo.
- **function** (Comando a Home Assistant): trasforma ogni comando in `msg.payload` con `action` e `data`.
- **Action** (nodi Home Assistant): imposta **Entity** sulla tua luce, ad esempio `light.lounge_lamp`, e lascia vuoto **Action**: lo fornisce la function.
- **Events: state** (nodi Home Assistant): imposta **Entity** sulla stessa luce.
- **function** (Stato da Home Assistant): trasforma lo stato dell'entità in `power` e `brightness`.
- **alexa-smart-home-v3-state**: invia quello stato ad Alexa e Google.

La prima function:

```js
// Turns commands into Home Assistant actions for a light
switch (msg.command) {
  case 'TurnOn':
    return { payload: { action: 'light.turn_on' } };
  case 'TurnOff':
    return { payload: { action: 'light.turn_off' } };
  case 'SetBrightness':
    return { payload: { action: 'light.turn_on', data: { brightness_pct: msg.payload } } };
  case 'AdjustBrightness':
    // Alexa only: "brighter" or "dim"
    return { payload: { action: 'light.turn_on', data: { brightness_step_pct: msg.payload } } };
}
return null;
```

La seconda function. Il nodo **Events: state** mette lo stato, `on` o `off`, in `msg.payload`, e l'intera entità in `msg.data.new_state`; Home Assistant indica la luminosità da 0 a 255:

```js
// The light changed in Home Assistant: tell Alexa and Google
const state = { power: msg.payload === 'on' ? 'ON' : 'OFF' };
const level = msg.data && msg.data.new_state && msg.data.new_state.attributes.brightness;
if (typeof level === 'number') state.brightness = Math.round(level / 2.55);
return { payload: { state }, acknowledge: true };
```

## Costruiscilo {#build}

1. Inserisci un nodo **alexa-smart-home-v3**, un nodo **function** e un nodo **Action** dalla sezione Home Assistant della palette, e collegali in fila.
2. Sotto, inserisci un nodo **Events: state**, un nodo **function** e un nodo **alexa-smart-home-v3-state**, e collegali in fila.
3. Incolla le due function qui sopra nei nodi function.
4. Fai doppio clic su ogni nodo di questo servizio, scegli il tuo account e il tuo dispositivo, poi scegli **Done**. In entrambi i nodi Home Assistant scegli il tuo server e la tua luce.
5. Scegli **Deploy**. Sotto il nodo del dispositivo vedi **connected**.

## Provalo {#example}

Di' "Hey Google, imposta [[device|Lampada del soggiorno]] al 40 percento".

1. Il nodo del dispositivo invia `msg.command` `SetBrightness` con `msg.payload` `40`.
2. La function passa questo al nodo **Action**:

```json
{ "action": "light.turn_on", "data": { "brightness_pct": 40 } }
```

3. Home Assistant accende la luce al 40% e il suo stato diventa `on` con una luminosità di 102.
4. Il nodo **Events: state** vede la modifica e la seconda function invia `{ "power": "ON", "brightness": 40 }` al nodo di stato. Le app Alexa e Google mostrano la luce accesa al 40%.

```check
Spegni la luce in Home Assistant: entro pochi secondi le app Alexa e Google la mostrano spenta. Se non succede, controlla che entrambi i nodi Home Assistant usino la stessa entità e che **Segnala stato** sia attivo per il dispositivo su questo sito.
```

## Altre entità {#other}

Interruttori e prese usano `switch.turn_on` e `switch.turn_off`; le coperture (tende e tapparelle) usano `cover.set_cover_position` con `position`; le entità climate usano `climate.set_temperature` con `temperature`. Home Assistant elenca ogni azione e i suoi dati in **Strumenti per sviluppatori**, poi **Azioni**. Consulta i [messaggi di stato](/help/reference/state-messages) per i nomi accettati dal nodo di stato.
