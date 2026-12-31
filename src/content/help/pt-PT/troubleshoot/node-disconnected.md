---
title: O nó indica disconnected
summary: Quando o Node-RED não consegue ligar-se ao serviço.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Os nós do Node-RED ligam-se ao serviço com o seu nome de utilizador e palavra-passe, através de uma ligação cifrada.

1. **Conta verificada?** Os nós só se conseguem ligar depois de o seu endereço de e-mail estar verificado.
2. **Nome de utilizador e palavra-passe:** faça duplo clique no nó, abra a sua conta com o botão do lápis e escolha **Check account**. Indica se o nome de utilizador e a palavra-passe funcionam, e quantos dispositivos a conta tem. Se alterou a palavra-passe neste site, introduza aqui a nova.
3. **Nomes de anfitrião:** **MQTT Hostname** e **Web API Hostname** devem ficar como estão.
4. **Rede:** o Node-RED precisa de chegar à internet pela porta 8883 (MQTT sobre TLS) e pela porta 443 (HTTPS). A versão 0.5.0 dos nós usa só a porta 8883 e verifica o certificado do servidor. Se a porta 8883 estiver bloqueada, os nós não se conseguem ligar. As versões anteriores recorriam à porta 1883 sem cifragem, e a 0.5.0 nunca o faz.
5. **Versões:** a versão 0.5.0 dos nós precisa do Node-RED 4.1 ou posterior e do Node.js 22.9 ou posterior. Com versões anteriores, fique na versão 0.4.
6. **Verifique a palavra-passe:** abra [/api/v1/devices](/api/v1/devices) no navegador e inicie sessão com o seu nome de utilizador e palavra-passe. Deve ver uma página de texto sobre os seus dispositivos. Se receber um erro, [reponha a palavra-passe](/lost-password).

Se o serviço recusar a ligação, o nó mostra o motivo por baixo, por exemplo "refused: not authorized". O registo do Node-RED mostra o que os nós estão a fazer, incluindo a versão quando se ligam. Consulte [pedir ajuda](/help/troubleshoot/asking-for-help).
