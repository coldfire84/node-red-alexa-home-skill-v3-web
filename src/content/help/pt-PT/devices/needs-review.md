---
title: "Precisa de revisão": o que significa e como resolver
summary: Os dispositivos guardados antes das verificações atuais podem precisar de uma alteração. Esta página indica cada problema e a respetiva solução.
order: 3
source: 1
contexts: needs-review-chip
related: devices/naming, troubleshoot/missing-device
---

Uma etiqueta **Precisa de revisão** junto a um dispositivo em **Os meus dispositivos** significa que o dispositivo foi guardado antes de o site verificar os dispositivos como o faz agora. A maioria continua a funcionar. Alguns problemas deixam o dispositivo fora da Alexa até os resolver.

Escolha a etiqueta para abrir o formulário do dispositivo na lista de problemas. Pode guardar outras alterações e resolver os problemas quando lhe for conveniente.

## Nome {#friendlyName}

**Efeito:** um nome com pontuação além de apóstrofos (por exemplo *Luz #2*) pode nem chegar à Alexa, e o dispositivo não aparece na aplicação Alexa.

**Solução:** mude-lhe o nome usando apenas letras, números, espaços e apóstrofos. Depois utilize o novo nome com a Alexa e atualize as rotinas. Consulte [dar nomes aos dispositivos](/help/devices/naming).

## Descrição {#description}

**Efeito:** a Alexa precisa de uma descrição com 1 a 128 caracteres. Até a corrigir, a Alexa recebe uma descrição encurtada, ou "Device controlled by Node-RED" quando não existe nenhuma.

**Solução:** introduza uma descrição curta, como *Candeeiro junto ao sofá*.

## Tipo de dispositivo {#displayCategories}

**Efeito:** até o corrigir, a Alexa recebe o dispositivo como **Avançado/outro**, um tipo que o Google não suporta.

**Solução:** escolha na lista o tipo mais próximo.

## Interfaces {#capabilities}

**Efeito:** uma interface que o site não conhece não faz nada; um dispositivo precisa de pelo menos uma que o site conheça.

**Solução:** escolha pelo menos uma interface da lista.

## Modos do termóstato {#thermostatModes}

**Efeito:** enquanto não tiver Aquecer ou Arrefecer, a Alexa recebe o termóstato com Aquecer.

**Solução:** marque Aquecer, Arrefecer ou ambos.

## Escala de temperatura {#temperatureScale}

**Efeito:** enquanto não houver uma escala definida, a Alexa e o Google recebem Celsius.

**Solução:** escolha Celsius ou Fahrenheit.

## Intervalo de temperatura {#temperatureRange}

**Efeito:** a Alexa e o Google usam este intervalo para recusar valores fora dele, por isso um mínimo acima do máximo impede o funcionamento.

**Solução:** introduza um mínimo abaixo do máximo, ou deixe ambos vazios.

## Intervalo de temperatura de cor {#colorTemperatureRange}

**Efeito:** o intervalo indica à Alexa e ao Google que tons de branco a luz consegue mostrar. Os tons da Alexa vão de 2200 (branco quente) a 7000 (branco frio).

**Solução:** introduza números inteiros de 1000 a 10000, com o mínimo abaixo do máximo.

## Verifique se funcionou {#check}

Depois de guardar, a etiqueta desaparece e o dispositivo é enviado de novo para a Alexa e o Google em poucos segundos.
