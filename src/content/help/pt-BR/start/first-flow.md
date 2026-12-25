---
title: Seu primeiro fluxo
summary: Veja um comando de voz chegar ao Node-RED. Não precisa de dispositivos inteligentes.
order: 7
step: 5
source: 1
---

Este fluxo mostra cada comando na barra lateral de depuração (debug) do Node-RED, para você testar tudo antes de conectar dispositivos reais.

```flow first-flow
```

## Importar {#import}

1. Escolha **Copiar fluxo** acima.
2. No Node-RED, abra o menu principal e escolha **Import**.
3. Cole o fluxo e escolha **Import**; depois clique na sua área de trabalho para posicioná-lo.
4. Clique duas vezes no nó **alexa-smart-home-v3**, escolha sua conta e seu dispositivo e depois escolha **Done**.
5. Escolha **Deploy**.

## Testar {#try}

1. Abra a barra lateral de depuração no Node-RED (o ícone de inseto no canto superior direito).
2. Diga "Alexa, ligue [[device]]" ou "Ok Google, ligue [[device]]".
3. Aparece uma mensagem na barra lateral com `msg.command` igual a `TurnOn` e `msg.payload` igual a `"ON"`.

```check
Você tem um comando de voz funcionando. Agora, troque o nó de depuração por algo que controle um dispositivo real: as [receitas de fluxo](/help/recipes) mostram como.
```

Se nada chegar, veja [A Alexa diz que o dispositivo não está respondendo](/help/troubleshoot/not-responding).
