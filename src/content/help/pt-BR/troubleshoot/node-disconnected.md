---
title: "O nó diz disconnected"
summary: Quando o Node-RED não consegue se conectar ao serviço.
order: 6
source: 1
related: start/install-nodes, troubleshoot/linking-fails
---

Os nós do Node-RED se conectam ao serviço com seu nome de usuário e senha, por uma conexão criptografada.

1. **Conta verificada?** Os nós não conseguem se conectar até o seu endereço de e-mail ser verificado.
2. **Nome de usuário e senha:** clique duas vezes no nó, abra sua conta com o botão de lápis e digite os dois de novo. Se você mudou sua senha neste site, digite a nova aqui.
3. **Nomes de host:** deixe **MQTT Hostname** e **Web API Hostname** como estão.
4. **Rede:** o Node-RED precisa acessar a internet nas portas 8883 (MQTT sobre TLS) e 443 (HTTPS). Se a porta 8883 estiver bloqueada, a versão 0.4.68 dos nós passa a usar a porta 1883, sem criptografia; para manter a conexão criptografada, libere a 8883 e bloqueie a 1883.
5. **Confira sua senha:** abra [/api/v1/devices](/api/v1/devices) no navegador e entre com seu nome de usuário e senha. Você deve ver uma página de texto sobre os seus dispositivos. Se aparecer um erro, [redefina sua senha](/lost-password).

O log do Node-RED mostra o que os nós estão fazendo, inclusive a versão deles: veja [pedir ajuda](/help/troubleshoot/asking-for-help).
