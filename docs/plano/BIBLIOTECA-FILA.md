# Biblioteca Viva · Etapa A · #198

## Para o produtor

A fila passa a conferir se já há uma revisão pendente ao reservar uma análise. A tese continua visível para comparação. A produção de posts, os agendamentos, o limite de análises e a cadência de leitura de documentos permanecem como estavam. Não há ação manual para limpar a fila.

## Regras do piloto

A cada reserva, comparar até 48 lotes antigos e 16 recentes da mesma marca e do mesmo usuário. Priorizar a quantidade de referências ausentes das últimas 12 tentativas, considerando a revisão da fonte. A cada quatro reservas atender o lote mais antigo. A checagem final no banco continua cobrindo mudanças durante a geração.

A capacidade conservadora é o menor valor entre o limite de chamadas e o número de reservas integrais de 70 mil tokens. A partir de dois dias de capacidade em estoque, limitar a entrada a um novo lote na janela móvel de 24 horas. Abaixo disso, permitir até dois dias de capacidade por janela. Manter a indexação e priorizar material novo. O controle de geração continua usando os limites anteriores. Acompanhar atraso de novas descobertas e revisar os parâmetros pelo uso.

## Verificação e retorno

- Rodar `node --experimental-strip-types --test scripts/teste-biblioteca-fila.mjs` com Node 24 e `deno check --no-config supabase/functions/library-scan/index.ts`.
- A alteração e a reversão conferem as assinaturas, as permissões e a ausência de tentativas em curso. Conservar a configuração de JWT e dependências do bundle instalado. Conferir as definições após cada operação.
- Usar BIBLIOTECA-FILA-VERIFICAR.sql em sessão autorizada com escopo local de usuário e marca. Acompanhar destinos disponíveis, causas de rejeição, oportunidades úteis e custo por tentativa. A métrica de referências novas não mede novidade semântica. A avaliação editorial pertence à próxima etapa.
- Para reverter, em janela sem tentativas, restaurar o bundle anterior de library-scan e aplicar o arquivo de mesmo nome em supabase/rollback. Preservar histórico, decisões e agenda. Não executar reprocessamento em massa.
