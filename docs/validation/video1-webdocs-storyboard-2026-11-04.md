# Execução do projeto `video1` — Webdocs / Testes de Storyboard

## Escopo e resultado

O projeto `video1` foi executado no canal `Webdocs — Testes de Storyboard` pelo fluxo real do ContentFlow. Os cinco processos configurados foram concluídos: Tema, Roteiro, Narração e Áudio, Assets Visuais e Edição.

A Edição terminou com 41 cenas animadas, prévia de 2 min 58 s e o arquivo final `storyboard-renderizado.mp4`. O arquivo possui 49.570.927 bytes, duração de 177,5 s, vídeo H.264 em 1280 × 720 a 30 fps e áudio AAC mono a 24 kHz. O SHA-256 persistido e o calculado no arquivo coincidem:

`2eed3677e2c8e3e14da17b9ec0100a1604b156b11a49bf54fdafedebea898b77`

Título, Thumbnail e Publicação não foram executados porque o canal não possui Método configurado para esses processos. Essa condição é uma lacuna de configuração, não um erro de execução; a própria interface mantém os três processos bloqueados e oferece `Criar ou importar método`.

## Erros observados

1. A primeira tentativa do Roteiro perdeu a leitura da resposta por timeout do CDP. A repetição controlada concluiu o Roteiro.
2. A primeira tentativa da Narração excedeu o prazo do Edge TTS. A repetição controlada gerou `edge-narration.mp3`.
3. O planejamento das cenas no ChatGPT encontrou, em tentativas sucessivas:
   - `O ChatGPT não abriu uma conversa nova no prazo.`
   - `Element is not focusable` ao focalizar o editor.
   - `CDP Runtime.evaluate: o Chrome não respondeu no prazo.` durante a leitura da resposta estruturada extensa.
4. A primeira execução da Edição foi cancelada depois de 2 das 41 animações. A recuperação por `Continuar pendentes` preservou as duas unidades concluídas e processou apenas as 39 restantes; a tentativa cancelada foi invalidada e não duplicou itens.

Ao final do cenário, a interface apresentou `0 erros de execução e 2 tarefas humanas pendentes`. As pendências humanas não invalidam o vídeo concluído e não correspondem a falhas do executor.

## Correções aplicadas

- A Browser Bridge agora ignora alvos desabilitados, tenta os candidatos focalizáveis em ordem e continua para o próximo editor quando um wrapper sob o ponto rejeita `DOM.focus`. O clique CDP permanece como fallback quando o nó localizado não aceita foco.
- A integração do ChatGPT passou a ler somente a resposta mais recente, reduzindo o volume devolvido pelo renderer em conversas longas.
- A leitura de respostas estruturadas extensas passou a usar prazo de 60 s.
- Depois de o prompt já ter sido enviado, até dois stalls transitórios de leitura são reconciliados na mesma conversa. Uma terceira falha consecutiva encerra com `COMMAND_OUTCOME_UNKNOWN`, sem reenviar silenciosamente o prompt nem duplicar o efeito externo.

O arquivo carregado pela extensão local da Browser Bridge foi sincronizado com a correção da fonte. Nenhuma versão, tag ou release foi criada.

## Evidências de validação

- A interface real mostra os três blocos de Edição como `Concluído` e exibe `storyboard-renderizado.mp4` como Vídeo final.
- O registro persistido da Edição está `completed`, inclusive a entrega de vídeo.
- O arquivo MP4 existe no storage local e seu hash coincide com o hash persistido.
- O teste da Browser Bridge reproduz um primeiro `DOM.focus` não focalizável e confirma o uso do candidato seguinte.
- O teste do ChatGPT reproduz um timeout transitório de `Runtime.evaluate` e confirma a reconciliação da mesma resposta, com o prazo de 60 s, sem novo envio.
- `node --test ecosystem/browser-bridge/test.mjs`: aprovado.
- `npm run test:browser-bridge`: aprovado.
- `node --test ecosystem/plugins/reference/chatgpt-browser-studio/test.mjs`: 97 testes aprovados.
- `npm run test:browser-runtime-core`: aprovado.

O cenário real concluiu depois das repetições controladas. A correção de reconciliação de timeout possui regressão automatizada específica; não foi provocado um novo stall artificial no provedor durante a execução já concluída, para evitar um novo efeito externo e conteúdo duplicado.
