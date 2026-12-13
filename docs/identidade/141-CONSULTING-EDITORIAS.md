# #141 — Perfil, editorias e calibração

## Comportamento

A recalibração passa por Perfil → Editorias → Calibração → Ativação. O produtor pode pedir uma proposta enxuta à Hive ou selecionar editorias existentes. Adaptações viram variantes da frente; o cadastro original permanece preservado. A seleção é explícita e entra na mesma sessão, sem catálogo paralelo.

Uma sessão antiga na calibração ou ativação, sem editorias aceitas, abre a revisão editorial. Respostas, materiais, propostas, amostras e feedback permanecem no banco. Não há script específico para modificar a sessão real do produtor.

O botão de consolidação propõe manter o identificador do perfil-alvo, usar um emissor institucional existente e arquivar somente rascunhos redundantes da mesma frente. Nada é aplicado pelo botão: a proposta precisa ser aceita e ativada. A ativação recusa arquivamento de perfil que já possua campanha, conteúdo, post ou snapshot. Emissores compartilhados e perfis de outras frentes não são reescritos.

## Contrato

- `communication_profiles.narration_policy`: `editorial_refs` selecionadas, `authorial_emitter_ref` permitido e `authorial_editorial_refs` explicitamente marcadas na curadoria. Ausência de política preserva o comportamento legado.
- A voz principal permanece no `emitter_id` do perfil. A exceção autoral não cria outro perfil. Em calibração é possível escolher a voz principal ou uma exceção habilitada.
- `_shared/setup-contract.ts` compartilha seleção editorial, atribuição e revisão da sessão com o cliente. Campos prometidos em um item `keep` não se sobrepõem à configuração real.
- `context_revision` de uma amostra registra os blocos aceitos e suas referências/versões-base. Mudança de composição torna a amostra histórica; editar feedback ou texto de resumo não muda a composição.
- A amostra lê a definição editorial em rascunho da sessão, incluindo variante inédita, sem ativação prévia. O servidor verifica os alvos e a revisão solicitada. O cliente confere novamente a sessão antes de acrescentar a amostra, evitando associar a resposta atrasada à nova configuração.
- Calibração não incrementa uso de arsenal/exemplos nem emite o evento de post produzido. Geração real continua sujeita ao provedor configurado pelo produtor; os testes não chamam IA paga.
- O resolvedor comum conserva o emissor no snapshot. Na produção planejada, o trigger `trg_setup_plan_narration` cria o snapshot específico da peça a partir do contexto congelado do ciclo. Texto, revisão, QA e visual recebem esse mesmo identificador. A versão do perfil também congela os dados do emissor autoral permitido.
- Editorias não selecionadas ou de outra frente são recusadas para perfis com seleção explícita. Recomendações de produção recebem somente o conjunto permitido.
- A ativação mantém a decisão explícita de dispensar a calibração, vinculada à revisão atual. Feedback de uma composição anterior não se transforma silenciosamente em aprendizado da nova.

## Publicação e compatibilidade

1. Validar build, funções, contratos puros, PostgreSQL e percurso local isolado.
2. Aplicar `20261213000001_setup_editorial_calibration.sql` por migration versionada no destino autorizado. Não usar `supabase db push`.
3. Publicar `identity-setup`, `generate-content`, `content-develop` e todos os consumidores dos módulos `_shared/context.ts`, `_shared/identity-draft.ts` e `_shared/cycle-production.ts` (inclusive importações transitivas). Conferir a lista no commit exato antes de publicar.
4. Publicar o cliente somente após o servidor: `identity-setup` consulta `setup_contract_version()` e só anuncia o protocolo v2 quando a migration também está disponível.
5. Retomar a sessão e revisar a consolidação e as editorias pela interface. A ativação dos dados continua sendo uma decisão do produtor, separada da publicação do código.

O rollback restaura a função de ativação e a composição anteriores e remove o trigger novo. Mantém a coluna aditiva como dado histórico; não apaga perfis, editorias, sessões, snapshots, versões ou política já registrada. Reverter também o cliente e as funções pelo commit anterior. Após uso real, analisar a versão a reativar em vez de executar limpeza em massa.

## Validação registrada

- Build local aprovado.
- Suíte pura: 238 testes aprovados (inclui 8 cenários novos da #141).
- Runtime Deno sem rede: 3 cenários de contexto em rascunho aprovados.
- PostgreSQL em memória: 13 verificações aprovadas, incluindo aplicação idempotente, consolidação, editoria inédita, histórico, aprendizado, atribuição congelada por peça e rollback. Executar com `HIVE_SETUP_RUNTIME=<diretório de ferramentas temporárias com @electric-sql/pglite> node e2e/local/identity-setup.mjs`. Ferramenta externa temporária, sem alterar as dependências da aplicação.
- F17 atualizado para a etapa editorial e calibração inédita; acrescenta três repetições do percurso de retomada/consolidação. 38 E2E dirigidos aprovados no primeiro commit. O pacote final passou pelo diagnóstico, dirigidos e estabilidade; a descoberta da suíte completa encontrou um teste Deno com extensão de teste Playwright. Arquivo renomeado para `identity-draft.deno.ts`; nova validação completa pendente no commit corrigido.
- Regressão completa: pendente. O runner `regressao-local.yml` é o caminho permitido; `regressao.yml` usa produção e não deve ser disparado nesta entrega.
- Nenhum deploy ou modificação direta em dados de produção durante a implementação e os testes locais.

Resultados finais de integração e publicação serão registrados na issue/PR pelo SHA efetivamente validado.
