---
title: Mudar de outro serviço
summary: Utilize este serviço ao lado de outro e depois passe os seus dispositivos para cá.
order: 4
source: 1
related: start/how-it-works
---

Os nós deste serviço e os de outros serviços semelhantes podem funcionar lado a lado, por isso pode testar antes de mudar.

1. Crie uma conta aqui e siga os [Primeiros passos](/help/start).
2. Adicione aqui os seus dispositivos. Enquanto os dois serviços estiverem a funcionar, dê-lhes nomes diferentes, para que a Alexa saiba a qual se refere.
3. Verifique os seus fluxos: este serviço envia `msg.command` e `msg.payload` (consulte as [mensagens](/help/reference/messages)), os nós de resposta usam `msg.acknowledge` e os nós de estado esperam `msg.payload.state`.
4. Substitua os nós do outro serviço por estes e, depois, remova os dispositivos do outro serviço e da aplicação Alexa.

Os serviços não partilham dados: precisa de uma conta nova aqui e de definir novamente os seus dispositivos.
