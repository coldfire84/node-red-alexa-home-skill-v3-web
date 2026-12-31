---
title: MQTT ierīces un Tasmota
summary: Darbiniet mājās nelielu MQTT brokeri ierīcēm ar Tasmota programmaparatūru.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Daudzas šīs palīdzības receptes caur MQTT sazinās ar ierīcēm, kurās darbojas [Tasmota](https://tasmota.github.io/docs/) programmaparatūra. Tas pats darbojas ar [ESPHome](https://esphome.io/) un ar jūsu pašu rakstītu programmaparatūru. MQTT vajadzīgs brokeris jūsu mājas tīklā: neliela programma, ar kuru savienojas gan ierīces, gan Node-RED.

```warning
Jūsu ierīces savienojas ar jūsu pašu brokeri, nekad ar šo pakalpojumu. Ar šo pakalpojumu savienojas tikai Node-RED mezgli, un šo savienojumu tie pārvalda jūsu vietā. Neievadiet sava konta paroli nevienā ierīcē.
```

## Brokeris {#broker}

[Mosquitto](https://mosquitto.org/) ir populāra izvēle. Tas darbojas uz neliela, vienmēr ieslēgta datora, Docker vai kā Home Assistant papildinājums. Sekojiet tā instalēšanas pamācībai un:

- pieprasiet lietotājvārdu un paroli (iestatiet `allow_anonymous false`),
- katrai ierīcei piešķiriet savu lietotājvārdu, lai varētu vienu noņemt, neietekmējot pārējās,
- turiet to savā mājas tīklā: nepāradresējiet tā portu no interneta.

Lai viena ierīce nevarētu lasīt vai mainīt citas ierīces tēmas, pievienojiet ACL failu (`acl_file` failā `mosquitto.conf`, skatiet [Mosquitto dokumentāciju](https://mosquitto.org/man/mosquitto-conf-5.html)). Piešķiriet Node-RED visas tēmas, bet katrai ierīcei tikai tās pašas tēmas:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto nolasa failu, kad tas startē vai kad tam liek pārlādēt konfigurāciju.

## Tasmota {#tasmota}

Katras ierīces Tasmota tīmekļa lapā atveriet **Configuration**, pēc tam **MQTT**, un ievadiet brokera adresi, ierīces lietotājvārdu un paroli, kā arī tēmu, piemēram, `kitchen-plug`. Pēc tam Tasmota klausās tēmā `cmnd/kitchen-plug/...` un ziņo tēmās `stat/kitchen-plug/...` un `tele/kitchen-plug/...`. Skatiet [Tasmota MQTT dokumentāciju](https://tasmota.github.io/docs/MQTT/).

## Node-RED {#node-red}

Pievienojiet savu brokeri vienreiz jebkurā mezglā **mqtt in** vai **mqtt out** (zīmuļa poga blakus **Server**). Receptes izmanto brokeri ar nosaukumu *Local MQTT broker* adresē `localhost`: nomainiet to uz savu.

## ESPHome un jūsu pašu programmaparatūra {#other-firmware}

ESPHome ir [MQTT komponents](https://esphome.io/components/mqtt.html): norādiet tam brokera adresi un lietotājvārdu, un tas publicēs katras entītijas stāvokli un klausīsies komandas tēmās ar ierīces nosaukumu. Savai programmaparatūrai katrai ierīcei izvēlieties komandu tēmu un stāvokļa tēmu. Node-RED plūsma ir tādas pašas uzbūves kā Tasmota receptēs: funkcija pārvērš katru komandu par MQTT ziņojumu, un mezgls **mqtt in** nodod ierīces stāvokli atpakaļ.

## Zigbee2MQTT un Home Assistant {#more}

- Zigbee ierīces caur Zigbee2MQTT: skatiet [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Ierīces, ko jau vadāt Home Assistant: skatiet [Home Assistant](/help/guides/home-assistant).
