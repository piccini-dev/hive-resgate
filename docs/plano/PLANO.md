# PLANO — Arquitetura editorial: Regulares, Avulsos e Conversões

> Insumo: documento do Marcos "HIVE | Arquitetura editorial e evolução da criação", de 09/12/2026.
> O plano anterior (estoque vivo, blocos 18–23, já no ar) está em [`PLANO-ESTOQUE.md`](PLANO-ESTOQUE.md). O do Tráfego segue pausado em [`PLANO-TRAFEGO.md`](PLANO-TRAFEGO.md).
> Decisões do Raul em 10/12: vídeo fica de fora; pode aumentar o número de telas; Regular é o editorial fixo do canal, com pauta semanal, como um jornal; **um Regular por rede**, não por conta.

## 1. Objetivo e critério de pronto

**Objetivo.** A Hive passa a ter três maneiras de pedir conteúdo e uma só esteira para produzi-lo:

```
Regulares (contínuo, por rede)  ┐
Campanhas (objetivo e prazo)    ├→ demanda → proposta a partir do estoque → peças → revisão
Avulsos   (pontual, N peças)    ┘        → aprovação → conversão opcional → destinos e Agenda
```

O Marcos já usa campanha como Regular: "Presença Marcos" (Instagram) e "Dia a Dia Linkedin" são campanhas de 2 semanas que ele recria quando acabam. O plano tira esse trabalho manual e dá nome ao que já acontece.

**Pronto quando**, no `hive-resgate`, logado como Marcos:
1. Em **Regulares** existe um editorial por rede (LinkedIn e Instagram) com editorias, frequência e formatos; a edição da semana abre sozinha, sem recriar nada.
2. A **reunião de pauta** da edição mostra a leitura da semana anterior (dizendo em quantas peças se baseia), pergunta se mantém editorias e frequência e se há enfoque, e a Hive propõe a pauta já desenvolvida a partir dos conteúdos-mãe.
3. Numa **campanha nova**, rede e formato são escolhidos antes da proposta, e a proposta e o plano de peças respeitam a escolha. Item descartado aparece com o motivo.
4. Em **Avulsos**, o Marcos pede N peças escolhendo rede, editoria (ou "a Hive recomenda"), formato, quantidade e uma orientação opcional, sem criar campanha.
5. Depois de aprovar uma peça, a Hive oferece **converter** para outra rede ou formato; a conversão nasce como peça nova em rascunho, com a origem visível, e não é barrada como repetição. A área **Conversões** lista as peças já criadas com filtros.
6. As diretrizes de escrita por rede e formato estão em **Diretrizes**, editáveis, e não só nos prompts das funções.
7. Regressão completa verde; `/impeccable critique` das telas novas sem P0.

## 2. Escopo

**Entra**
- Demanda única no ciclo (`campaign_cycles.plan.demand`), lida pela proposta de produção.
- Rede e formato na origem das Campanhas.
- Diretrizes por rede e formato em `bee_directives`.
- Avulsos em lote, sobre o estoque.
- Regulares: configuração permanente, edição semanal e reunião de pauta.
- Leitura de desempenho por rede e por editoria, calculada (sem IA) a partir de `post_metrics`.
- Conversões: imediata (depois da aprovação) e por galeria; linhagem; exceção na trava de repetição.
- LinkedIn só texto, como último bloco, depois de mapear a publicação.

**Não entra**
- Vídeo e Reels (decisão do Raul em 10/12).
- Inteligência ampliada (P2 do documento): busca externa, leitura de desempenho escrita por IA, recomendação autônoma de temas.
- Série histórica de métricas: `post_metrics` guarda uma linha por peça e fonte, sobrescrita a cada coleta.
- Marcar editoria nos 479 posts importados sem editoria. Eles contam na média da rede, não na leitura por editoria.
- Plano ACJ para Regulares: o Regular nasce sem ele (a tela já trata a falta como aviso).
- Tirar o contêiner "Sem campanha" e reescrever as RPCs de produção para funcionarem sem ciclo (ver §11).
- Agenda, aprovação e publicação: continuam com os contratos atuais (`schedule-piece`, `approve_piece`, `publishOne`, `piece_readiness`).

## 3. Usuários e fluxos

Usuário: **Marcos** (produtor). Raul acompanha e decide.

### F1 · Regular: configurar uma vez
1. Regulares › "Novo Regular". Escolhe a rede. Rede que já tem Regular ativo não aparece.
2. Escolhe perfil de comunicação, editorias (das cadastradas) com quantas peças por semana cada uma, e formatos preferidos (dos compatíveis com a rede, ou "a Hive escolhe").
3. Dá um nome (sugestão: "LinkedIn | Presença e Autoridade"). Ativar.
4. As contas da rede entram como destinos; a frequência por conta sai da soma das editorias.

### F2 · Edição da semana (reunião de pauta)
1. Regulares › abre o Regular. A edição da semana atual já existe; a da semana seguinte pode ser aberta.
2. **Leitura:** por editoria e para a rede, alcance e engajamento médios das peças publicadas nas últimas 4 semanas, a diferença para a média da rede e o número de peças. Com menos de 3 peças, aparece "sem base para comparar". Observação e hipótese ficam separadas e rotuladas.
3. **Pergunta 1:** "Mantemos as editorias e frequências?" Manter, ou trocar por outras já cadastradas e ajustar as quantidades. Criar ou editar editoria é só em Editorias (link).
4. **Pergunta 2:** "Quer dar um enfoque específico nesta edição?" Texto opcional.
5. A Hive propõe a pauta: cada item com conteúdo-mãe, material, rede, formato e editoria. O Marcos aprova, troca, ajusta ou pede outra proposta (a tela de proposta da Produção, já existente).
6. As peças seguem para revisão, aprovação, destinos e Agenda.
7. Durante a semana, "Incluir peça extra" abre o Avulso com a rede e o Regular preenchidos.

### F3 · Campanha
Como hoje (tipo → proposta → ativa), com duas mudanças: a tela "tipo" pergunta também o formato (por rede escolhida, ou "a Hive escolhe"), e a proposta estratégica recebe rede e formato.

### F4 · Avulso
Criar › "Peças avulsas": rede → editoria ou "a Hive recomenda" → formato → quantidade (1 a 10) → orientação opcional → a Hive propõe os itens a partir do estoque → peças → revisão. O caminho "tenho uma ideia própria" (tela atual "Um conteúdo") continua disponível por um link.

### F5 · Conversão
- **Imediata:** ao aprovar uma peça, "Converter para outro canal/formato" ou "Agora não". Escolhe o destino entre as combinações disponíveis; nasce uma peça nova em rascunho.
- **Pelo acervo:** Conversões › galeria com filtros (marca, rede, formato, campanha ou Regular, status, período) › escolhe a peça › escolhe o destino.
- A peça convertida mostra "Convertida de …" e a original mostra as conversões. Nada é republicado sozinho.

## 4. Arquitetura

```mermaid
flowchart TD
  R[Regulares<br/>campaigns kind=regular] -->|edição = ciclo semanal| D
  C[Campanhas<br/>campaigns] -->|ciclo semanal| D
  A[Avulsos e Conversões<br/>contêiner Sem campanha] -->|um ciclo por pedido| D
  D[Demanda do ciclo<br/>campaign_cycles.plan.demand] --> P[recommendCycleProduction<br/>sequence-script]
  E[Estoque: conteúdos-mãe + descobertas] --> P
  DIR[bee_directives<br/>universal, rede, formato, editoria] --> G
  P --> AP[approve_cycle_production] --> PL[content_piece_plans]
  PL --> G[reserve_production_piece + sequence-script image/script]
  G --> PC[user_posts + post_units] --> RV[Revisão e aprovação]
  RV -->|converter| A
  RV --> AG[Destinos e Agenda]
  M[post_metrics] --> L[Leitura da edição<br/>cálculo no app] --> R
```

- **Um objeto para as três modalidades.** Regular e contêiner de Avulsos são linhas de `campaigns`, distinguidas por `metadata.kind` (`'regular'`, `'avulso'`; ausente = campanha). Já é assim com o Avulso (`src/lib/campaign/avulso.ts`).
- **Edição = `campaign_cycles`.** O Regular não tem `end_date` nem `duration_weeks`; cada edição é criada quando aberta (`ensureEdition`), com `idx` calculado da semana.
- **Demanda = `campaign_cycles.plan.demand`.** O que o produtor pediu para aquele ciclo: redes, formatos, editorias com quantidade, enfoque, orientação e, na conversão, a peça de origem. A edição do Regular, o Avulso e a Conversão gravam demanda; a campanha continua valendo sem ela.
- **Um só motor de proposta.** `recommendCycleProduction` (`supabase/functions/_shared/cycle-production.ts`) lê a demanda quando existe; a aprovação continua em `approve_cycle_production`, a reserva em `reserve_production_piece` e o progresso em `save_production_progress`.
- **Lógica pura** em `src/lib/campaign/` e `supabase/functions/_shared/`, testável sem banco, como `production-novelty.ts`.

## 5. Stack e versões

Sem dependência nova. React 18 + Vite + TypeScript + Tailwind + Zustand. Supabase (Postgres, RLS, Edge Functions Deno, pg_cron). IA pela chave Gemini do usuário, com a `MODEL_CHAIN` de `_shared/gemini.ts`. A leitura de desempenho não chama IA.

## 6. Modelo de dados

Tudo em migration aditiva e idempotente, com rollback em `supabase/rollback/`, aplicada por `npm run sql -- -f`.

### 6.1 `campaigns` (sem coluna nova)
Regular:
```jsonc
{
  "type": "organica", "status": "active",
  "start_date": "<segunda-feira da ativação>", "end_date": null, "duration_weeks": null,
  "account_ids": ["<contas conectadas da rede>"],
  "cadence": { "<account_id>": <soma das quantidades das editorias> },
  "profile_id": "<perfil>",
  "metadata": {
    "kind": "regular",
    "content_source": "archive",
    "networks": ["linkedin"],                       // exatamente uma rede
    "regular": {
      "editorials": [{ "slug": "provocacao-de-crenca", "per_week": 1 }],
      "formats": ["carousel", "image"]              // vazio = a Hive escolhe
    }
  }
}
```
Campanha ganha `metadata.formats`: `{ "instagram": ["carousel"], "linkedin": [] }` (lista vazia ou chave ausente = a Hive escolhe). `metadata.networks` já existe.

Regra de um Regular ativo por rede: validada no app (`regularProblems`), sem índice no banco.

### 6.2 `campaign_cycles.plan.demand` (chave nova no JSON)
```ts
interface CycleDemand {
  networks: Array<'instagram' | 'linkedin'>;       // vazio = sem restrição
  formats: Array<'image' | 'carousel' | 'story'>;  // vazio = a Hive escolhe
  items: Array<{ editorial_slug: string | null; count: number }>; // null = a Hive recomenda a editoria
  focus: string | null;        // enfoque da edição
  note: string | null;         // orientação do avulso
  profile_id: string | null;   // avulso e conversão: o contêiner não tem perfil
  regular_id: string | null;   // avulso ligado a um Regular ("peça extra")
  converted_from: string | null; // conversão: id da peça de origem
}
```
`plan` já é `jsonb`, e `approve_cycle_production` preserva as outras chaves (`plan = COALESCE(plan,'{}') || {production: …}`, `20261125000001_estoque_vivo.sql`).

Cuidado: o ProductionHub só grava o plano padrão (`buildCyclePlan`) quando `cycle.plan` é nulo (linhas 109 e 122). Com a demanda gravada antes, o plano existe mas não tem `needs`, `channels` nem `calendar`. Quem grava a demanda grava junto o plano padrão, ou o ProductionHub passa a testar `plan.totals` em vez de `plan`.

### 6.3 `bee_directives`
`scope` passa a aceitar `'format'`, com `scope_ref = '<rede>/<formato>'` (ex.: `instagram/carousel`). Ordem no prompt: universal → rede → formato → editoria; diretriz `inviolavel` vale sobre as demais, como hoje.

Limites técnicos (caracteres, número de páginas, dimensões) continuam no código e em `format_capabilities`. Diretriz é orientação de escrita, não limite.

### 6.4 Linhagem de conversão
- `content_piece_plans.converted_from uuid null references user_posts(id) on delete set null`
- `user_posts.converted_from uuid null references user_posts(id) on delete set null`, com índice parcial `where converted_from is not null`.
- `approve_cycle_production` aceita `converted_from` no item e grava no plano; `reserve_production_piece` copia do plano para a peça.
- Cadeia: `contents` (conteúdo-mãe) → `user_posts` original → `user_posts.converted_from` → publicações. Cópias para outra conta continuam em `metadata.delivery_of`; não são conversão.

### 6.5 Sem mudança
`contents`, `content_base_versions`, `content_base_uses`, `knowledge_discoveries`, `bee_editorials`, `format_capabilities`, `post_metrics`, tabelas de publicação. `editorial_lines` e `editorial_line_runs` ficam como estão (legado sem leitura no app).

## 7. Integrações

### `sequence-script` (estendida)
- `recommend_cycle_plan`: lê `cycle.plan.demand`. Redes e formatos da demanda substituem `campaign.metadata.networks` e `metadata.formats`. As editorias e quantidades entram no texto que a IA recebe; o enfoque e a orientação entram como "objetivo" e "pedido do produtor". A resposta passa por `applyDemand`, que devolve `{ items, dropped: [{ item, reason }], missing: [{ editorial_slug, count }] }`; `dropped` e `missing` voltam para a tela.
- `production_context`: em ciclo com demanda, o perfil vem de `demand.profile_id` quando a campanha não tem (hoje vem da ideia do ciclo avulso, `_shared/cycle-production.ts:17`).
- `image` e `script`: quando a peça tem `converted_from`, carregam o texto da peça de origem (frase, legenda e páginas) num bloco "PEÇA DE ORIGEM: adapte para esta rede e este formato, não copie".

### `campaign-strategy` (estendida)
Entrada ganha `networks: string[]` e `formats: Record<string, string[]>`. O texto que a IA recebe passa a dizer para quais redes e formatos a estratégia é, e que cada rede tem estratégia própria quando há mais de uma.

### Trava de repetição (`_shared/production-repeat.ts`, `_shared/production-novelty.ts`)
`checkProductionRepeat` deixa de comparar a peça convertida com a própria linhagem: a peça de origem, as cópias de entrega dela e as outras conversões da mesma origem. Qualquer outra peça continua valendo como repetição.

### Diretrizes
`loadBeeContext` (`_shared/bee-context.ts`) e a cópia própria do `generate-content` passam a buscar também `scope = format` com `scope_ref = '<rede>/<formato>'`. `sequence-script` informa o formato ao montar o contexto (`brainFor`).

### `campaign-tick`
Sem mudança de contrato. Já ignora campanha sem `end_date` para encerrar e já marca como `done` o ciclo vencido em `ready`. Conferir no bloco 28 que ele não gera pauta antiga para o Regular (só gera quando a campanha tem ideias, e o fluxo do acervo não cria ideias).

## 8. Convenções

- **Regras técnicas:** `AGENTS.md`. Migration, deploy de função e E2E são tarefas `exec:claude`. Ordem: migration aditiva → função → app.
- **Pastas e nomes:**
  - `supabase/functions/_shared/demand.ts` (puro, importado pelo app e pelas funções): tipos `CycleDemand`, `DemandNetwork`, `DemandFormat`; `readDemand(raw)`, `demandTotal(demand)`, `applyDemand(items, demand)`, `demandBrief(demand, editorials)`.
  - `src/lib/campaign/demand.ts`: `demandOf(cycle)`, `demandProblems(demand, capabilities, editorialSlugs)`; reexporta os tipos e o `demandTotal`.
  - `src/lib/campaign/kind.ts` (bloco 28): `campaignKind(c): 'campanha' | 'regular' | 'avulso'`, `isRegular(c)`; `isAvulso` continua em `avulso.ts`.
  - `src/lib/campaign/regular.ts`: `regularProblems`, `createRegular`, `editionRange`, `editionIdx`, `ensureEdition`, `editionDemand`.
  - `src/lib/campaign/reading.ts`: `editionReading(posts, metrics, network, editorials, today)`.
  - `src/lib/campaign/conversion.ts`: `conversionTargets(piece, capabilities)`, `startConversion(piece, target)`, `lineageOf(piece, pieces)`.
  - Telas: `src/pages/regulares/` (lista, configuração, edição), `src/pages/criar/Avulsos.tsx`, `src/pages/conversoes/Conversoes.tsx`.
- **Textos da interface:** "Regulares", "Edição", "Reunião de pauta", "Peças avulsas", "Conversões". "Programas Editoriais" não é usado.
- **Testes:** unitários `e2e/unit-demand.spec.ts`, `unit-regular.spec.ts`, `unit-reading.spec.ts`, `unit-conversion.spec.ts` (somar à lista do `playwright.unit.config.ts`), mais casos em `unit-production-plan.spec.ts`; E2E `f36-avulsos`, `f37-regulares`, `f38-conversoes`, com `mockEdge`.
- **Ambiente:** sem variável nova.

## 9. Segurança e dados pessoais

- Sem tabela nova. As colunas novas herdam a RLS de `user_posts` e `content_piece_plans`; as RPCs alteradas continuam `SECURITY INVOKER`.
- `converted_from` só aceita peça do próprio usuário: a RPC confere o dono antes de gravar.
- A conversão manda o texto de uma peça já aprovada para a IA do próprio usuário; nada novo sai da conta.
- A regra atual continua: nenhum caso real, nome ou detalhe identificável da Biblioteca vai para peça.
- Voz (AGENTS regra 9): diretriz por formato é editada pelo Marcos em Diretrizes; a Hive não cria diretriz sozinha. A leitura de desempenho não altera editoria nem voz.
- Dados reais do Marcos: transformar as campanhas "Presença Marcos" e "Dia a Dia Linkedin" em Regulares só com o aval dele, com `SELECT` antes do `UPDATE` (bloco 31).
- Auditoria de segurança no fechamento do bloco 30 (RPCs alteradas).

## 10. Blocos

| NN | Nome | Objetivo | Entregável verificável | Depende de | Tarefas |
| --- | --- | --- | --- | --- | --- |
| 24 | Demanda única | Um jeito só de dizer o que o ciclo pede, lido pela proposta | Ciclo com `plan.demand` gera proposta só com a rede, o formato, as editorias e a quantidade pedidos; descartes aparecem com motivo | — | 7 |
| 25 | Rede e formato na origem | Campanha decide rede e formato antes da estratégia | Wizard pergunta formato; `campaign-strategy` recebe rede e formato; plano de peças respeita | 24 | 5 |
| 26 | Diretrizes por rede e formato | Orientação de escrita em dado, editável | Diretriz `instagram/carousel` criada em Diretrizes aparece no texto que a IA recebe ao gerar um carrossel do Instagram | — | 5 |
| 27 | Avulsos | N peças sem campanha, a partir do estoque | Pedido de 3 peças de LinkedIn numa editoria vira 3 peças em revisão; `f36` verde | 24 | 6 |
| 28 | Regulares: configuração e edição | Editorial fixo por rede, com edição semanal automática | Regular criado; edição da semana aberta sozinha; listas, Agenda e início tratam campanha sem fim | 24 | 7 |
| 29 | Reunião de pauta | Leitura, duas perguntas e proposta desenvolvida | Edição com leitura e perguntas gera a pauta; peças chegam à revisão; `f37` verde | 28, 27 | 6 |
| 30 | Conversões e linhagem | Converter na aprovação ou pela galeria, com origem rastreável | Peça aprovada vira rascunho em outra rede ou formato, sem bloqueio de repetição; galeria com filtros; `f38` verde | 27 | 7 |
| 31 | Virada e fechamento | Levar o Marcos para o modelo novo e conferir tudo | Campanhas recorrentes viram Regulares (com aval); critique sem P0; nota para o Marcos | 29, 30 | 5 |
| 32 | LinkedIn só texto | Texto sem arte como formato da esteira | Post só de texto produzido, aprovado e agendado no LinkedIn | 31 | a detalhar |

### Tarefas previstas por bloco

**24 · Demanda única**
1. `_shared/demand.ts`: tipos, `readDemand` e `demandTotal`; testes em `unit-demand`.
2. `_shared/demand.ts`: `applyDemand` (filtra rede, formato e editoria, corta o excesso e devolve descartes e faltas com motivo) e `demandBrief` (o pedido em texto para a IA); testes em `unit-demand`.
3. App: `CyclePlan.demand` em `src/types/campaign.ts` e `src/lib/campaign/demand.ts` (`demandOf`, `demandProblems`); testes em `unit-demand`.
4. `recommendCycleProduction`: demanda no texto da IA, `applyDemand` na resposta, `dropped` e `missing` no retorno; o objetivo da semana usa `demand.focus` quando houver.
5. Proposta no app carrega `dropped` e `missing` (`production-plan.ts`, `production-api.ts`); `defaultCapability` e `shortfallNote`; testes em `unit-production-plan`.
6. ProductionHub: plano padrão também quando o ciclo já tem demanda (ver §6.2); descartes e faltas à vista; inclusão manual e troca de rede partem da demanda (ou de `metadata.networks`), não de "carrossel do Instagram".
7. `exec:claude`: caso no `f35`, deploy da `sequence-script`, conferir versão, regressão, telas em 375 px e desktop.

`CampaignKind` e `kind.ts` ficam para o bloco 28, onde são usados pela primeira vez.

**25 · Rede e formato na origem**
1. `NewCampaign` (tela "tipo"): formato por rede escolhida, a partir de `format_capabilities`, ou "a Hive escolhe"; grava `metadata.formats`.
2. `campaign-strategy`: entradas `networks` e `formats`, usadas no texto da IA; `edge.campaignStrategy` e o wizard passam os valores.
3. `recommendCycleProduction`: sem demanda, filtra formatos por `campaign.metadata.formats`.
4. `CampaignDetail` ("Redes dos próximos posts"): editar também os formatos.
5. `exec:claude`: deploy da `campaign-strategy`; ajustar `f2-campanha` e `f33`; regressão.

**26 · Diretrizes por rede e formato**
1. `exec:claude`: migration `bee_directives` (`scope` aceita `format`), com rollback. Sem seed automático.
2. `_shared/bee-context.ts` e `generate-content`: buscar e renderizar o escopo `format` na ordem do §6.3; teste da montagem.
3. `sequence-script`: informar rede e formato ao `brainFor`.
4. Tela Diretrizes: grupo "Rede e formato", com seletor entre as combinações de `format_capabilities`.
5. `exec:claude`: proposta de diretrizes iniciais a partir das regras hoje escritas nos prompts (legenda do Instagram, carrossel, stories), para o Marcos curar em Diretrizes; deploy das duas funções.

**27 · Avulsos**
1. `avulso.ts`: `startAvulsoBatch(demand, accounts)` cria o ciclo no contêiner com `plan.demand`; testes da parte pura.
2. `Production.tsx`: ciclo avulso com demanda vai para o ProductionHub no modo estoque, com o passo a passo "Pedido → Posts".
3. Perfil e estoque para ciclo com demanda: `cycleProductionContext` e `baseApi.catalog` usam `demand.profile_id`.
4. Tela `Avulsos` (`/criar/avulsos`): rede → editoria ou recomendação → formato → quantidade → orientação; `WizardShell` e `ChoiceCard`.
5. `CreateHub`: entrada "Peças avulsas" e o link "tenho uma ideia própria" para a tela atual.
6. E2E `f36-avulsos`; regressão.

**28 · Regulares: configuração e edição**
1. `kind.ts` (`campaignKind`, `isRegular`) e `regular.ts`: `regularProblems`, `createRegular`, `editionRange`, `editionIdx`, `ensureEdition`; testes em `unit-regular`.
2. `campaignApi`: `list()` passa a excluir `kind = regular`; `listRegulars()`.
3. Campanha sem fim, parte 1 (lib): `home.ts` (`LIVE_CAMPAIGN`, pendências, "termina em N dias"), `plan.ts` (`levelsForCycle` sem matriz), `dates.ts` (`campaignWeek`), `priority.ts`.
4. Campanha sem fim, parte 2 (telas): `CampaignCyclePicker`, `CampaignTimeline`, barras da `Agenda`, `Pipeline`, `PlanStep` (ACJ com `duration_weeks ?? 8`).
5. Tela Regulares: lista por rede e formulário de configuração (F1).
6. Tela do Regular: edições (atual, próxima, anteriores), editar configuração, pausar; rotas e item no menu.
7. `exec:claude`: conferir o `campaign-tick` com um Regular de teste; regressão.

**29 · Reunião de pauta**
1. `reading.ts`: `editionReading` (média por editoria e por rede, diferença para a média da rede, `n`, rótulo observação ou hipótese, mínimo de 3 peças); testes em `unit-reading`.
2. Tela da edição: cartão de leitura com os limites da evidência à vista.
3. Tela da edição: as duas perguntas e `editionDemand`, que grava `plan.demand`.
4. Proposta e produção da edição pelo ProductionHub no modo estoque; "Incluir peça extra" abre o Avulso com `regular_id`, e a edição lista esses avulsos.
5. Início e Agenda: pendência "edição da semana sem pauta" e o Regular na lente da Agenda.
6. E2E `f37-regulares`; regressão.

**30 · Conversões e linhagem**
1. `exec:claude`: migration das colunas `converted_from` e das RPCs `approve_cycle_production` e `reserve_production_piece`, com rollback.
2. Trava de repetição: exceção para a linhagem em `scopedPostHistoryQuery` e `checkProductionRepeat`; testes.
3. `sequence-script` (`image` e `script`): bloco "PEÇA DE ORIGEM".
4. `conversion.ts`: `conversionTargets`, `startConversion` (ciclo no contêiner avulso com um item fixo), `lineageOf`; testes em `unit-conversion`.
5. Oferta depois da aprovação em `ReviewStep` e `SequenceWorkspace`: "Converter para outro canal/formato" e "Agora não".
6. Tela Conversões: galeria com filtros (reaproveitar `PipelineFilter`), escolha do destino e a linhagem na peça.
7. `exec:claude`: deploy, auditoria de segurança, E2E `f38-conversoes`, regressão.

**31 · Virada e fechamento** (`exec:claude`)
1. Mostrar ao Raul o `SELECT` das campanhas recorrentes do Marcos e, com aval, transformá-las em Regulares (ou criar os Regulares e deixar as campanhas terminarem).
2. Decidir com o Raul o destino do "Reaproveitar" da tela antiga de novo post, que a Conversão substitui.
3. `/impeccable critique` e `polish` das telas novas, em 375 px e desktop.
4. Teste real, sem publicar: uma edição, um avulso e uma conversão com a chave do Marcos; relatório para o Raul.
5. Regressão completa e nota para o Marcos.

**32 · LinkedIn só texto**
Começa por um mapeamento (`exec:claude`): `format_capabilities`, checagens de formato nas RPCs, `piece_readiness`, revisão sem arte e publicação de texto puro em `_shared/publish.ts`. As tarefas são detalhadas depois dele.

## 11. Riscos e perguntas em aberto

- **O contêiner "Sem campanha" continua.** O documento pede Avulsos "sem campanha artificial". Para o Marcos não há campanha: ele não cria nem vê nenhuma. Por baixo, as RPCs de produção, o uso dos conteúdos-mãe e a reserva de material exigem um ciclo. Tirar o contêiner é reescrever essas RPCs, com risco alto de regressão e nenhum ganho na tela.
- **Leitura semanal com pouca evidência.** Só 76 das 555 peças com métrica têm editoria (de 4 a 22 por editoria). A leitura mostra o número de peças e não compara com menos de 3. Recomendação escrita por IA fica para o P2.
- **Conversão só para peças da esteira atual.** Peça antiga ou importada não tem conteúdo-mãe validado; a galeria mostra essas peças como "não disponível para conversão". Pergunta para o Marcos: isso basta?
- **Peça extra dentro da edição.** O plano liga o avulso ao Regular por `regular_id` em vez de reabrir a aprovação da edição. Conferir o replanejamento do ProductionHub na escrita das issues do bloco 29; se ele já permitir somar itens, usar isso.
- **Formato preferido contra o julgamento da Hive.** Com formato fixo, a proposta perde a liberdade de escolher carrossel ou imagem pelo conteúdo. Padrão: "a Hive escolhe".
- **Contrato durante o deploy.** O app antigo continua no ar até o Netlify publicar. `plan.demand` e `converted_from` são opcionais, então função nova com app antigo funciona; a ordem continua migration → função → app.
- **`generate-content` com duas cópias do contexto.** A mudança das diretrizes precisa entrar nas duas (`bee-context.ts` e a cópia do `generate-content`); o teste do bloco 26 cobre as duas.
- **Pergunta para o Marcos (bloco 28):** os nomes dos Regulares e as editorias de cada rede saem das campanhas atuais dele ou ele define de novo?
- **Pergunta para o Raul (bloco 32):** LinkedIn só texto entra mesmo depois da virada, ou sobe de prioridade?
