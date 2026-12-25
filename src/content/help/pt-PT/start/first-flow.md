---
title: O seu primeiro fluxo
summary: Veja um comando de voz chegar ao Node-RED. Não são necessários dispositivos inteligentes.
order: 7
step: 5
source: 1
---

Este fluxo mostra cada comando na barra lateral de depuração (debug) do Node-RED, para que possa testar tudo antes de ligar dispositivos reais.

```flow first-flow
```

## Importar {#import}

1. Escolha **Copiar fluxo** acima.
2. No Node-RED, abra o menu principal e escolha **Import**.
3. Cole o fluxo e escolha **Import**; depois clique na sua área de trabalho para o colocar.
4. Faça duplo clique no nó **alexa-smart-home-v3**, escolha a sua conta e o seu dispositivo e depois escolha **Done**.
5. Escolha **Deploy**.

## Experimentar {#try}

1. Abra a barra lateral de depuração no Node-RED (o ícone do inseto no canto superior direito).
2. Diga "Alexa, liga [[device]]" ou "Ok Google, liga [[device]]".
3. Aparece uma mensagem na barra lateral com `msg.command` definido como `TurnOn` e `msg.payload` definido como `"ON"`.

```check
Já tem um comando de voz a funcionar. A seguir, substitua o nó de depuração por algo que controle um dispositivo real: as [receitas de fluxos](/help/recipes) mostram como.
```

Se não chegar nada, consulte [A Alexa diz que o dispositivo não está a responder](/help/troubleshoot/not-responding).
