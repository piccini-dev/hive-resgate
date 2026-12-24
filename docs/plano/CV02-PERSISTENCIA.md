# CV-02 — persistência de evidências (proposta para implantação)
 
**Status:** rascunho aditivo, não aplicado. O arquivo CV02-PERSISTENCIA.sql não está em supabase/migrations de propósito. Antes de promovê-lo, verificar o ambiente isolado, revisar as políticas, executar os ensaios abaixo e obter autorização de implantação do Marcos.
 
## Modelo
 
- cv02_objective_versions: meta e regra verificável versionadas por campanha, perfil e conta. Selecionar a versão explicitamente no ciclo; mudar objetivo/critério cria próxima versão, não reinterpreta o passado. A versão efetiva começa em effective_from. Conta e perfil precisam estar vinculados à campanha nova. Meta ausente é null.
- cv02_follower_samples: ponto datado no fuso explicitado, com fonte e referência. A conta é a unidade de registro e o saldo permanece da conta, mesmo com campanhas concorrentes. O piloto aceita registro manual confirmado; o retrato Instagram existente pode ser mostrado isoladamente, mas não se transforma em série nem é rotulado automaticamente como coleta autorizada. Registros conflitantes no mesmo dia/fonte/fuso não produzem saldo; corrigir apenas com novo procedimento de revisão explícito.
- cv02_objective_records: eventos normalizados, chave opaca do interlocutor/oportunidade/pedido, resultado, prova e confirmação explícita. Para venda, valores em unidades monetárias menores (centavos em BRL), líquidos, vinculados a pedido. Estorno total confirmado tem receita líquida zero. Nenhum nome, texto de mensagem, e-mail, CPF, token ou conteúdo de CRM.
- cv02_reconciliations: confirmação explícita de cobertura da fonte na janela fechada, com recibo opaco. Ausência de confirmação não vira zero. Revisão posterior pode revogar cobertura. Estado comercial e reconciliação do mesmo dia divergentes permanecem inconclusivos.
 
As chaves de conta/campanha são validadas na inserção por RLS, mas não são chaves estrangeiras com restrição ou cascata para tabelas operacionais. Assim, exclusão/remapeamento existente não é bloqueado e o histórico anterior não é silenciosamente reatribuído. A cascata a partir do dono ou da versão do objetivo mantém integridade interna. Nenhuma função SECURITY DEFINER; nenhuma mudança nas tabelas existentes.
 
## Fontes e implantação
 
No piloto, fonte manual = registro conferido pelo produtor, não coleta automática. O cliente não pode inserir evento em fonte comercial/automática nem fingir captura Instagram API: as políticas limitam gravação manual. Para operar CRM/pedidos ou capturar Instagram automaticamente, validar permissões, identidade da conta, identificadores, dados mínimos, janela e contrato externo antes de conceder acesso de serviço. Nenhuma coleta paga será disparada por abrir a página.
 
Schema existente conferido em 24/12/2026 por SELECT de metadados (não de linhas de campanhas): campaigns.id, user_id, profile_id e social_accounts.id/user_id são UUID; campaigns.account_ids é UUID[]; profile_needs_review é boolean; metadata é JSONB; as políticas atuais de campanhas e contas permitem somente o dono. A nova proposta não modifica essas estruturas.
 
## Verificação obrigatória em banco isolado
 
1. Criar dois donos sintéticos, contas e campanhas CV-01; conferir que somente o dono pode consultar/inserir, e que uma conta/perfil de outro dono ou não vinculada é recusada.
2. Testar anon sem acesso; cliente autenticado sem UPDATE/DELETE nas quatro tabelas; fonte automática/comercial no caminho manual recusada; legado e encerramento simples recusados.
3. Testar inserção manual com dia do fuso válido, zero real, data futura recusada, dois pontos conflitantes e empate entre registros. Conferir que só as evidências da versão selecionada chegam ao motor.
4. Testar nova versão com novo critério, campanha concorrente compartilhando conta, fonte divergente, reconciliação revogada, pagamento, estorno, atualização tardia e dados faltantes. Simular retorno 403 sem contornar RLS.
5. Conferir que os fluxos antigos e a agenda permanecem intactos. Sem site/DB de produção até autorização.
 
## Reversão
 
Primeiro retirar o consumidor CV-02 da aplicação; preservar os quatro históricos (exportação controlada, sem dados sensíveis). Revogar novas inserções sem remover leitura histórica, se necessário. Uma eventual remoção física das quatro tabelas exige confirmação explícita e backup verificado; preceder a remoção das tabelas dependentes antes das metas. Não executar rollback destrutivo automático. A proposta ainda não tem migração/rollback aplicados.
