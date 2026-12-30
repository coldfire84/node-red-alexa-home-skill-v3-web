---
title: Atingiu um limite
summary: Os limites por conta e por dispositivo, e quando são repostos.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Os limites protegem o serviço e mantêm-no rápido e fiável para todos. É muito pouco provável que os atinja na utilização diária. Pode atingi-los durante testes.

| O quê | Limite |
|---|---|
| Dispositivos por conta | 300, o máximo que a Alexa permite |
| Pedidos de estado da Alexa (por exemplo, um dispositivo aberto na aplicação Alexa) | 250 por dispositivo, por hora |
| Pedidos do Google (comandos e estado) | 1000 por conta, por hora |
| Associação da skill da Alexa | 20 por conta, por hora |

Os comandos não contam para o limite de estado da Alexa. O início de sessão, o registo e outras páginas também têm limites por endereço, para proteger contra abusos.

## Quando atinge um limite {#reached}

- **Pedidos de estado da Alexa:** a aplicação Alexa não consegue mostrar o estado desse dispositivo até passar a hora. A barra lateral de depuração do Node-RED mostra um aviso. Não deixe a aplicação Alexa aberta num dispositivo durante muito tempo.
- **Pedidos do Google:** o Google é recusado até passar a hora.
- **Associação:** espere uma hora antes de voltar a associar.

Os limites podem mudar sem aviso prévio.
