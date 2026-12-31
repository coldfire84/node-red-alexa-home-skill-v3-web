---
title: MQTT įrenginiai ir Tasmota
summary: Namuose paleiskite nedidelį MQTT tarpininką įrenginiams su Tasmota programine įranga.
order: 1
source: 3
related: guides/zigbee2mqtt, guides/home-assistant, recipes/plugs, recipes/lights
---

Daugelis šios pagalbos receptų per MQTT bendrauja su įrenginiais, kuriuose veikia [Tasmota](https://tasmota.github.io/docs/) programinė įranga. Tas pats tinka [ESPHome](https://esphome.io/) ir jūsų pačių parašytai programinei įrangai. MQTT reikia tarpininko (broker) jūsų namų tinkle: nedidelės programos, prie kurios jungiasi ir įrenginiai, ir Node-RED.

```warning
Jūsų įrenginiai jungiasi prie jūsų pačių tarpininko, niekada prie šios paslaugos. Prie šios paslaugos jungiasi tik Node-RED mazgai, ir tą ryšį jie tvarko už jus. Neįrašykite savo paskyros slaptažodžio į jokį įrenginį.
```

## Tarpininkas {#broker}

[Mosquitto](https://mosquitto.org/) – populiarus pasirinkimas. Jis veikia mažame nuolat įjungtame kompiuteryje, Docker arba kaip Home Assistant priedas. Vadovaukitės jo diegimo instrukcija ir:

- reikalaukite naudotojo vardo ir slaptažodžio (nustatykite `allow_anonymous false`),
- kiekvienam įrenginiui suteikite atskirą naudotojo vardą, kad galėtumėte vieną pašalinti nepaveikdami kitų,
- laikykite jį savo namų tinkle: neperadresuokite jo prievado iš interneto.

Kad vienas įrenginys negalėtų skaityti ar keisti kito įrenginio temų, pridėkite ACL failą (`acl_file` faile `mosquitto.conf`, žr. [Mosquitto dokumentaciją](https://mosquitto.org/man/mosquitto-conf-5.html)). Suteikite Node-RED visas temas, o kiekvienam įrenginiui tik jo paties:

```
user node-red
topic readwrite #

user kitchen-plug
topic readwrite +/kitchen-plug/#
```

Mosquitto failą nuskaito paleidžiamas arba gavęs nurodymą įkelti nustatymus iš naujo.

## Tasmota {#tasmota}

Kiekvieno įrenginio Tasmota tinklalapyje atidarykite **Configuration**, tada **MQTT**, ir įveskite savo tarpininko adresą, įrenginio naudotojo vardą ir slaptažodį bei temą, pavyzdžiui, `kitchen-plug`. Tada Tasmota klausosi temos `cmnd/kitchen-plug/...` ir praneša temose `stat/kitchen-plug/...` ir `tele/kitchen-plug/...`. Žr. [Tasmota MQTT dokumentaciją](https://tasmota.github.io/docs/MQTT/).

## Node-RED {#node-red}

Savo tarpininką vieną kartą pridėkite bet kuriame mazge **mqtt in** arba **mqtt out** (pieštuko mygtukas šalia **Server**). Receptuose naudojamas tarpininkas, pavadintas *Local MQTT broker*, adresu `localhost`: pakeiskite jį savuoju.

## ESPHome ir jūsų pačių programinė įranga {#other-firmware}

ESPHome turi [MQTT komponentą](https://esphome.io/components/mqtt.html): nurodykite jam tarpininko adresą ir naudotojo vardą, ir jis skelbs kiekvieno objekto būseną bei klausysis komandų temose su įrenginio pavadinimu. Savo programinei įrangai kiekvienam įrenginiui pasirinkite komandų temą ir būsenos temą. Node-RED srautas atrodo taip pat kaip Tasmota receptuose: funkcija kiekvieną komandą paverčia MQTT pranešimu, o mazgas **mqtt in** grąžina įrenginio būseną.

## Zigbee2MQTT ir Home Assistant {#more}

- Zigbee įrenginiai per Zigbee2MQTT: žr. [Zigbee2MQTT](/help/guides/zigbee2mqtt).
- Įrenginiai, kuriuos jau valdote Home Assistant: žr. [Home Assistant](/help/guides/home-assistant).
