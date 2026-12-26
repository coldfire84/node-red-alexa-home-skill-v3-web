---
title: Skift fra en anden tjeneste
summary: Kør denne tjeneste side om side med en anden, og flyt derefter dine enheder over.
order: 4
source: 1
related: start/how-it-works
---

Noderne til denne tjeneste og noderne til andre lignende tjenester kan køre side om side, så du kan teste, før du skifter.

1. Opret en konto her, og følg [Kom godt i gang](/help/start).
2. Tilføj dine enheder her. Giv dem andre navne, mens begge tjenester kører, så Alexa ved, hvilken du mener.
3. Tjek dine flows: denne tjeneste sender `msg.command` og `msg.payload` (se [beskeder](/help/reference/messages)), svar-noder bruger `msg.acknowledge`, og status-noder forventer `msg.payload.state`.
4. Udskift den anden tjenestes noder med disse, og fjern derefter enhederne fra den anden tjeneste og fra Alexa-appen.

Tjenesterne deler ingen data: du skal have en ny konto her og oprette dine enheder igen.
