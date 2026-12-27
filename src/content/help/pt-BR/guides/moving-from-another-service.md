---
title: "Migrar de outro serviço"
summary: Use este serviço junto com outro e depois transfira seus dispositivos.
order: 4
source: 1
related: start/how-it-works
---

Os nós deste serviço e os de outros serviços parecidos podem funcionar lado a lado, então você pode testar antes de migrar.

1. Crie uma conta aqui e siga os [Primeiros passos](/help/start).
2. Adicione seus dispositivos aqui. Enquanto os dois serviços estiverem rodando, use nomes diferentes, para a Alexa saber qual você quer.
3. Confira seus fluxos: este serviço envia `msg.command` e `msg.payload` (veja as [mensagens](/help/reference/messages)), os nós de resposta usam `msg.acknowledge` e os nós de estado esperam `msg.payload.state`.
4. Troque os nós do outro serviço por estes e depois remova os dispositivos do outro serviço e do app Alexa.

Os serviços não compartilham dados: você precisa de uma conta nova aqui e de cadastrar seus dispositivos de novo.
