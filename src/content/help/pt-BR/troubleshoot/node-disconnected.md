---
title: "O nó diz disconnected"
summary: Quando o Node-RED não consegue se conectar ao serviço.
order: 6
source: 3
related: start/install-nodes, troubleshoot/linking-fails
---

Os nós do Node-RED se conectam ao serviço com seu nome de usuário e senha, por uma conexão criptografada.

1. **Conta verificada?** Os nós não conseguem se conectar até o seu endereço de e-mail ser verificado.
2. **Nome de usuário e senha:** clique duas vezes no nó, abra sua conta com o botão de lápis e escolha **Check account**. Ele diz se o nome de usuário e a senha funcionam, e quantos dispositivos a conta tem. Se você mudou sua senha neste site, digite a nova aqui.
3. **Nomes de host:** deixe **MQTT Hostname** e **Web API Hostname** como estão.
4. **Rede:** o Node-RED precisa acessar a internet nas portas 8883 (MQTT sobre TLS) e 443 (HTTPS). A versão 0.5.0 dos nós usa só a porta 8883 e verifica o certificado do servidor. Se a porta 8883 estiver bloqueada, os nós não conseguem se conectar. Versões anteriores passavam a usar a porta 1883 sem criptografia, e a 0.5.0 nunca faz isso.
5. **Versões:** a versão 0.5.0 dos nós precisa do Node-RED 4.1 ou mais recente e do Node.js 22.9 ou mais recente. Em versões anteriores, continue na versão 0.4.
6. **Confira sua senha:** abra [/api/v1/devices](/api/v1/devices) no navegador e entre com seu nome de usuário e senha. Você deve ver uma página de texto sobre os seus dispositivos. Se aparecer um erro, [redefina sua senha](/lost-password).

Se o serviço recusar a conexão, o nó mostra o motivo embaixo, por exemplo "refused: not authorized". O log do Node-RED mostra o que os nós estão fazendo, inclusive a versão deles quando se conectam. Veja [pedir ajuda](/help/troubleshoot/asking-for-help).
