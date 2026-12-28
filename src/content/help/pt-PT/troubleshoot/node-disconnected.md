---
title: O nó indica disconnected
summary: Quando o Node-RED não consegue ligar-se ao serviço.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Os nós do Node-RED ligam-se ao serviço com o seu nome de utilizador e palavra-passe, através de uma ligação cifrada.

1. **Conta verificada?** Os nós só se conseguem ligar depois de o seu endereço de e-mail estar verificado.
2. **Nome de utilizador e palavra-passe:** faça duplo clique no nó, abra a sua conta com o botão do lápis e introduza-os de novo. Se alterou a palavra-passe neste site, introduza aqui a nova.
3. **Nomes de anfitrião:** **MQTT Hostname** e **Web API Hostname** devem ficar como estão.
4. **Rede:** o Node-RED precisa de chegar à internet pela porta 8883 (MQTT sobre TLS) e pela porta 443 (HTTPS). Se a porta 8883 estiver bloqueada, a versão 0.4.68 dos nós recorre à porta 1883 sem cifragem. Para manter a ligação cifrada, permita a 8883 e bloqueie a 1883.
5. **Verifique a palavra-passe:** abra [/api/v1/devices](/api/v1/devices) no navegador e inicie sessão com o seu nome de utilizador e palavra-passe. Deve ver uma página de texto sobre os seus dispositivos. Se receber um erro, [reponha a palavra-passe](/lost-password).

O registo do Node-RED mostra o que os nós estão a fazer, incluindo a versão. Consulte [pedir ajuda](/help/troubleshoot/asking-for-help).
