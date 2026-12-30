---
title: Llegaste a un límite
summary: Los límites por cuenta y por dispositivo, y cuándo se reinician.
order: 5
source: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Los límites protegen el servicio y lo mantienen rápido y confiable para todos. Es muy poco probable que llegues a ellos en el uso diario. Puedes llegar a ellos mientras haces pruebas.

| Qué | Límite |
|---|---|
| Dispositivos por cuenta | 300, el máximo que admite Alexa |
| Peticiones de estado de Alexa (por ejemplo, un dispositivo abierto en la app de Alexa) | 250 por dispositivo y hora |
| Peticiones de Google (órdenes y estado) | 1000 por cuenta y hora |
| Vinculación de la skill de Alexa | 20 por cuenta y hora |

Las órdenes no cuentan para el límite de estado de Alexa. El inicio de sesión, el registro y otras páginas también tienen límites por dirección, como protección frente a abusos.

## Cuando llegas a uno {#reached}

- **Peticiones de estado de Alexa:** la app de Alexa no puede mostrar el estado de ese dispositivo hasta que pase la hora. La barra lateral de depuración de Node-RED muestra un aviso. No dejes la app de Alexa abierta en un dispositivo durante mucho tiempo.
- **Peticiones de Google:** Google se rechaza hasta que pase la hora.
- **Vinculación:** espera una hora antes de volver a vincular.

Los límites pueden cambiar sin previo aviso.
