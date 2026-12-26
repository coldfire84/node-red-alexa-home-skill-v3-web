---
title: "“Precisa de revisão”: o que significa e como resolver"
summary: Dispositivos salvos antes das verificações atuais podem precisar de ajuste. Esta página lista cada problema e como resolvê-lo.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

A etiqueta **Precisa de revisão** ao lado de um dispositivo em **Meus dispositivos** quer dizer que o dispositivo foi salvo antes de o site verificar os dispositivos como faz hoje. A maioria desses dispositivos continua funcionando. Alguns problemas deixam o dispositivo fora da Alexa até você resolvê-los.

Escolha a etiqueta para abrir o formulário do dispositivo na lista de problemas. Você pode salvar outras alterações e resolver os problemas quando quiser.

## Nome {#friendlyName}

**Efeito:** um nome com pontuação além de apóstrofos (por exemplo *Luz #2*) pode nem chegar à Alexa, e o dispositivo não aparece no app Alexa.

**Solução:** renomeie usando apenas letras, números, espaços e apóstrofos. Depois use o novo nome com a Alexa e atualize as rotinas. Veja [nomes de dispositivos](/help/devices/naming).

## Descrição {#description}

**Efeito:** a Alexa precisa de uma descrição com 1 a 128 caracteres. Até você corrigir, a Alexa recebe uma descrição encurtada, ou "Device controlled by Node-RED" quando não há nenhuma.

**Solução:** digite uma descrição curta, como *Luminária ao lado do sofá*.

## Tipo de dispositivo {#displayCategories}

**Efeito:** até você corrigir, a Alexa recebe o tipo **Avançado/outro**, que o Google não aceita.

**Solução:** escolha na lista o tipo mais parecido.

## Interfaces {#capabilities}

**Efeito:** uma interface que o site não conhece não faz nada; o dispositivo precisa de pelo menos uma que ele conheça.

**Solução:** escolha pelo menos uma interface da lista.

## Modos do termostato {#thermostatModes}

**Efeito:** enquanto não tiver Aquecer ou Resfriar, a Alexa recebe a informação de que o termostato tem Aquecer.

**Solução:** marque Aquecer, Resfriar ou os dois.

## Escala de temperatura {#temperatureScale}

**Efeito:** enquanto não houver uma escala definida, a Alexa e o Google recebem Celsius.

**Solução:** escolha Celsius ou Fahrenheit.

## Intervalo de temperatura {#temperatureRange}

**Efeito:** a Alexa e o Google usam esse intervalo para recusar valores fora dele, então um mínimo acima do máximo impede o dispositivo de funcionar.

**Solução:** digite um mínimo menor que o máximo, ou deixe os dois em branco.

## Intervalo de temperatura de cor {#colorTemperatureRange}

**Efeito:** o intervalo diz à Alexa e ao Google quais tons de branco a luz consegue mostrar. Os tons da Alexa vão de 2200 (branco quente) a 7000 (branco frio).

**Solução:** digite números inteiros de 1000 a 10000, com o mínimo menor que o máximo.

## Confira se funcionou {#check}

Depois que você salva, a etiqueta some e o dispositivo é enviado de novo à Alexa e ao Google em poucos segundos.
