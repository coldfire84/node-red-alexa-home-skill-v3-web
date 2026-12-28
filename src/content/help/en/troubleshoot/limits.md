---
title: You have reached a limit
summary: The limits per account and device, and when they reset.
order: 5
revision: 3
contexts: limits
related: troubleshoot/not-responding, devices/change-and-delete
---

Limits protect the service and keep it fast and reliable for everyone. You are very unlikely to reach them in daily use. You might reach them while testing.

| What | Limit |
|---|---|
| Devices per account | 300, the most Alexa allows |
| Alexa state requests (for example a device open in the Alexa app) | 250 per device, per hour |
| Google requests (commands and state) | 1,000 per account, per hour |
| Linking the Alexa skill | 20 per account, per hour |

Commands do not count towards the Alexa state limit. Sign-in, registration and other pages also have limits per address, to protect against abuse.

## When you reach one {#reached}

- **Alexa state requests:** the Alexa app cannot show that device's state until the hour is up. Node-RED's debug sidebar shows a warning. Don't leave the Alexa app open on a device for long periods.
- **Google requests:** Google is refused until the hour is up.
- **Linking:** wait an hour before linking again.

Limits can change without notice.
