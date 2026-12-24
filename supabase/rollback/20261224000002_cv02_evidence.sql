-- CV-02 rollback conservador: desabilita NOVOS registros autenticados, preserva dados e SELECT do dono.
-- Primeiro desativar consumidor no app. Não apagar tabelas, dados ou vínculos.
begin;
set local lock_timeout = '5s';
drop policy if exists cv02_versions_insert on public.cv02_objective_versions;
drop policy if exists cv02_followers_insert on public.cv02_follower_samples;
drop policy if exists cv02_records_insert on public.cv02_objective_records;
drop policy if exists cv02_recon_insert on public.cv02_reconciliations;
revoke insert on public.cv02_objective_versions,public.cv02_follower_samples,public.cv02_objective_records,public.cv02_reconciliations from authenticated;
revoke insert (id,campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from,target_count,target_revenue_minor,currency) on public.cv02_objective_versions from authenticated;
revoke insert (id,account_id,source,sample_day,timezone,followers,evidence_ref) on public.cv02_follower_samples from authenticated;
revoke insert (id,objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed,revenue_minor) on public.cv02_objective_records from authenticated;
revoke insert (id,objective_version_id,period_from,period_to,checked_day,complete,receipt_ref) on public.cv02_reconciliations from authenticated;
commit;
