---
title: "Você atingiu um limite"
summary: Os limites por conta e por dispositivo, e quando eles são zerados.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Os limites protegem o serviço e o mantêm rápido e confiável para todos. É muito improvável que você chegue a eles no uso diário. Você pode chegar a eles durante testes.

| O quê | Limite |
|---|---|
| Dispositivos por conta | 300, o máximo que a Alexa permite |
| Solicitações de estado da Alexa (por exemplo, um dispositivo aberto no app Alexa) | 250 por dispositivo, por hora |
| Solicitações do Google (comandos e estado) | 1.000 por conta, por hora |
| Vinculação da skill da Alexa | 20 por conta, por hora |

Os comandos não contam para o limite de estado da Alexa. Login, cadastro e outras páginas também têm limites por endereço, para proteger contra abusos.

## Quando você atinge um {#reached}

- **Solicitações de estado da Alexa:** o app Alexa não consegue mostrar o estado daquele dispositivo até a hora acabar. A barra lateral de depuração do Node-RED mostra um aviso. Não deixe o app Alexa aberto em um dispositivo por muito tempo.
- **Solicitações do Google:** o Google é recusado até a hora acabar.
- **Vinculação:** espere uma hora antes de vincular de novo.

Os limites podem mudar sem aviso.
