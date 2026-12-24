-- CV-02 · decisão explícita do produtor para o próximo ciclo. Aditiva, sem alterações de agenda/produção.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
create table if not exists public.cv02_plan_decisions(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 campaign_id uuid not null, source_cycle_id uuid not null, target_cycle_id uuid not null, account_id uuid not null,
 objective_version_id uuid not null references public.cv02_objective_versions(id) on delete cascade,
 decision text not null check(decision in ('collect','maintain','test_adjustment')),
 rationale text not null check(length(trim(rationale)) between 1 and 1000),
 method text not null check(method='cv02-v1'),
 window_from date not null, window_to date not null check(window_from<window_to),
 as_of date not null check(as_of>=window_from),
 follower_ids uuid[] not null default '{}', record_ids uuid[] not null default '{}', reconciliation_ids uuid[] not null default '{}',
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and octet_length(snapshot::text)<=12000
   and (snapshot->>'interpretation' in ('measured','associated','inconclusive')) is true
   and (jsonb_typeof(snapshot->'complete')='boolean') is true
   and (decision<>'test_adjustment' or (snapshot->>'complete'='true' and snapshot->>'interpretation'<>'inconclusive')) is true),
 created_at timestamptz not null default now(),
 check(cardinality(follower_ids)+cardinality(record_ids)+cardinality(reconciliation_ids)<=1000),
 check(array_position(follower_ids,null) is null and array_position(record_ids,null) is null and array_position(reconciliation_ids,null) is null),
 unique(target_cycle_id,account_id)
);
alter table public.cv02_plan_decisions enable row level security;
revoke all on public.cv02_plan_decisions from public,anon,authenticated;
grant select on public.cv02_plan_decisions to authenticated,service_role;
grant insert (campaign_id,source_cycle_id,target_cycle_id,account_id,objective_version_id,decision,rationale,method,
 window_from,window_to,as_of,follower_ids,record_ids,reconciliation_ids,snapshot) on public.cv02_plan_decisions to authenticated;
drop policy if exists cv02_plan_decisions_select on public.cv02_plan_decisions;
create policy cv02_plan_decisions_select on public.cv02_plan_decisions for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists cv02_plan_decisions_insert on public.cv02_plan_decisions;
create policy cv02_plan_decisions_insert on public.cv02_plan_decisions for insert to authenticated with check (
 user_id=(select auth.uid())
 and exists(select 1 from public.campaigns c
   join public.campaign_cycles s on s.campaign_id=c.id and s.user_id=c.user_id
   join public.campaign_cycles t on t.campaign_id=c.id and t.user_id=c.user_id and t.idx=s.idx+1
   join public.cv02_objective_versions g on g.campaign_id=c.id and g.user_id=c.user_id and g.profile_id=c.profile_id
   join public.social_accounts a on a.id=g.account_id and a.user_id=c.user_id and a.platform=g.platform
   where c.id=cv02_plan_decisions.campaign_id and c.user_id=cv02_plan_decisions.user_id
    and c.status='active' and c.metadata->>'cv'='1' and not coalesce(c.profile_needs_review,false)
    and s.id=cv02_plan_decisions.source_cycle_id and t.id=cv02_plan_decisions.target_cycle_id and t.status='not_started'
    and t.start_date>s.end_date and s.start_date=cv02_plan_decisions.window_from and s.end_date+1=cv02_plan_decisions.window_to
    and s.start_date<=(now() at time zone g.timezone)::date and cv02_plan_decisions.as_of<=(now() at time zone g.timezone)::date
    and g.id=cv02_plan_decisions.objective_version_id and g.account_id=cv02_plan_decisions.account_id
    and a.id=any(c.account_ids) and g.effective_from<=s.start_date
    and snapshot->>'objective'=g.objective and snapshot->>'source'=g.source
    and not exists(select 1 from public.cv02_objective_versions newer where newer.user_id=g.user_id
      and newer.campaign_id=g.campaign_id and newer.account_id=g.account_id and newer.profile_id=g.profile_id
      and newer.effective_from<=s.start_date and newer.version>g.version)
    and (case when g.objective='instagram_growth' then cardinality(record_ids)=0 and cardinality(reconciliation_ids)=0
              else cardinality(follower_ids)=0 end)
    and not exists(select 1 from unnest(follower_ids) as ids(id) where not exists(
      select 1 from public.cv02_follower_samples f where f.id=ids.id and f.user_id=g.user_id and f.account_id=g.account_id and f.source=g.source and f.timezone=g.timezone))
    and not exists(select 1 from unnest(record_ids) as ids(id) where not exists(
      select 1 from public.cv02_objective_records e where e.id=ids.id and e.user_id=g.user_id and e.objective_version_id=g.id))
    and not exists(select 1 from unnest(reconciliation_ids) as ids(id) where not exists(
      select 1 from public.cv02_reconciliations e where e.id=ids.id and e.user_id=g.user_id and e.objective_version_id=g.id))
 )
);
-- Serializa a inserção com mudanças de estado do destino sem alterar o plano.
create or replace function public.cv02_guard_plan_decision() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 perform 1 from public.campaign_cycles where id=new.target_cycle_id and user_id=auth.uid() and status='not_started' for update;
 if not found then raise exception 'Próximo ciclo já iniciado ou indisponível.' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function public.cv02_guard_plan_decision() from public,anon;
drop trigger if exists cv02_guard_plan_decision on public.cv02_plan_decisions;
create trigger cv02_guard_plan_decision before insert on public.cv02_plan_decisions for each row execute function public.cv02_guard_plan_decision();
commit;
