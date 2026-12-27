---
title: How it works
summary: What happens between "Alexa, turn on the lamp" and your Node-RED flow.
order: 1
revision: 2
---

This site connects Alexa and Google Home to your own Node-RED. You describe your devices here, link your Alexa or Google account, and Node-RED receives each command as a message that your flow can act on.

```sources
```

```diagram
voice | You speak | "Alexa, turn on the lamp"
cloud | Alexa or Google | Sends the command to this site
server | This site | Passes it to your Node-RED over a secure connection
workflow | Your flow | Receives msg.command and msg.payload
light-bulb | Your device | Turns on, then your flow can report its new state
```

## What you need {#what-you-need}

- Node-RED, on a home server, a small single-board computer, or any computer that stays on.
- The Alexa app or the Google Home app on your phone.
- Something to control: smart plugs, lights or anything Node-RED can talk to. To begin, you need no hardware at all: your first flow only shows the command in Node-RED.

## The steps {#steps}

1. Create and verify your account.
2. Add your first device on this site.
3. Install the Node-RED nodes and sign in with your account.
4. Connect Alexa, or connect Google Home, or both.
5. Build your first flow and try a voice command.

Each step takes a few minutes. You can add the other assistant at any time later.
