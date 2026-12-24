-- Interrompe novas decisões e preserva o histórico e a leitura.
begin;
revoke insert on public.cv02_plan_decisions from authenticated;
-- Revogue também os grants por coluna.
revoke insert (campaign_id,source_cycle_id,target_cycle_id,account_id,objective_version_id,decision,rationale,method,
 window_from,window_to,as_of,follower_ids,record_ids,reconciliation_ids,snapshot) on public.cv02_plan_decisions from authenticated;
drop policy if exists cv02_plan_decisions_insert on public.cv02_plan_decisions;
commit;
