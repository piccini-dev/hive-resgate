-- CV-02 · migração exclusivamente aditiva. Autorização de Marcos para seguir sem novo banco.
-- Não altera registros ou estruturas operacionais. API permanece desativada até validação funcional.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table if not exists public.cv02_objective_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  campaign_id uuid not null,
  profile_id uuid not null,
  account_id uuid not null,
  platform text not null check (platform in ('instagram','linkedin')),
  version integer not null check (version > 0),
  objective text not null check (objective in ('instagram_growth','linkedin_authority','relationship','b2b_opportunity','formation_sale')),
  source text not null check (length(trim(source)) between 1 and 100),
  criterion text not null check (length(trim(criterion)) between 1 and 2000),
  association_rule text not null check (length(trim(association_rule)) between 1 and 2000),
  timezone text not null,
  effective_from date not null,
  target_count bigint check (target_count between -9007199254740991 and 9007199254740991),
  target_revenue_minor bigint check (target_revenue_minor between 0 and 9007199254740991),
  currency text,
  created_at timestamptz not null default now(),
  unique (user_id,campaign_id,account_id,version),
  check (objective <> 'instagram_growth' or platform='instagram'),
  check (objective <> 'linkedin_authority' or platform='linkedin'),
  check (target_count is null or objective='instagram_growth' or target_count>=0),
  check ((objective='formation_sale' and currency is not null and currency ~ '^[A-Z]{3}$')
    or (objective<>'formation_sale' and currency is null and target_revenue_minor is null))
);

-- Conta e não campanha: um mesmo ponto pode servir a várias campanhas, sem atribuição exclusiva.
create table if not exists public.cv02_follower_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  source text not null check (source in ('manual','instagram_api')),
  sample_day date not null,
  timezone text not null,
  followers bigint not null check (followers between 0 and 9007199254740991),
  evidence_ref text not null check (length(trim(evidence_ref)) between 1 and 300),
  created_at timestamptz not null default now(),
  unique (user_id,account_id,source,sample_day,timezone,followers)
);

-- Eventos normalizados, sem conteúdo de conversas, e-mail, CPF, nome ou credenciais.
-- event_key identifica evento; entity_key identifica interlocutor, oportunidade ou pedido.
create table if not exists public.cv02_objective_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  objective_version_id uuid not null references public.cv02_objective_versions(id) on delete cascade,
  event_key text not null check (length(trim(event_key)) between 1 and 150),
  entity_key text not null check (length(trim(entity_key)) between 1 and 150),
  event_day date not null,
  recorded_day date not null check (recorded_day>=event_day),
  trace_ref text not null check (length(trim(trace_ref)) between 1 and 300),
  state text not null check (state in ('qualified','accepted','paid','refunded','rejected','pending')),
  confirmed boolean not null default false,
  revenue_minor bigint check (revenue_minor between 0 and 9007199254740991),
  created_at timestamptz not null default now()
);

create table if not exists public.cv02_reconciliations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  objective_version_id uuid not null references public.cv02_objective_versions(id) on delete cascade,
  period_from date not null,
  period_to date not null check (period_to>period_from),
  checked_day date not null check (checked_day>=period_to),
  complete boolean not null default false,
  receipt_ref text not null check (length(trim(receipt_ref)) between 1 and 300),
  created_at timestamptz not null default now()
);

create index if not exists cv02_records_goal_period_idx on public.cv02_objective_records(user_id,objective_version_id,event_day,recorded_day);
create index if not exists cv02_reconcile_goal_period_idx on public.cv02_reconciliations(user_id,objective_version_id,period_from,period_to,checked_day);
create index if not exists cv02_versions_user_campaign_idx on public.cv02_objective_versions(user_id,campaign_id,account_id,version desc);

alter table public.cv02_objective_versions enable row level security;
alter table public.cv02_follower_samples enable row level security;
alter table public.cv02_objective_records enable row level security;
alter table public.cv02_reconciliations enable row level security;
revoke all on public.cv02_objective_versions,public.cv02_follower_samples,public.cv02_objective_records,public.cv02_reconciliations from public,anon,authenticated;
grant select on public.cv02_objective_versions,public.cv02_follower_samples,public.cv02_objective_records,public.cv02_reconciliations to authenticated;
-- IDs podem ser fornecidos para repetição idempotente; dono e created_at são do servidor.
grant insert (id,campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from,target_count,target_revenue_minor,currency)
  on public.cv02_objective_versions to authenticated;
grant insert (id,account_id,source,sample_day,timezone,followers,evidence_ref)
  on public.cv02_follower_samples to authenticated;
grant insert (id,objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed,revenue_minor)
  on public.cv02_objective_records to authenticated;
grant insert (id,objective_version_id,period_from,period_to,checked_day,complete,receipt_ref)
  on public.cv02_reconciliations to authenticated;
-- A API não tem UPDATE/DELETE: a versão, o evento e a reconciliação são históricos.
-- A implantação futura pode conceder acesso específico de serviço à integração autorizada.

drop policy if exists cv02_versions_select on public.cv02_objective_versions;
create policy cv02_versions_select on public.cv02_objective_versions for select to authenticated
using ((select auth.uid())=user_id);
drop policy if exists cv02_versions_insert on public.cv02_objective_versions;
create policy cv02_versions_insert on public.cv02_objective_versions for insert to authenticated with check (
  (select auth.uid())=user_id
  and exists(select 1 from pg_catalog.pg_timezone_names tz where tz.name=cv02_objective_versions.timezone)
  and effective_from >= (now() at time zone timezone)::date
  and exists(select 1 from public.campaigns c join public.social_accounts a on a.id=cv02_objective_versions.account_id
    where c.id=cv02_objective_versions.campaign_id and c.user_id=cv02_objective_versions.user_id
      and a.user_id=cv02_objective_versions.user_id and a.platform=cv02_objective_versions.platform
      and c.profile_id=cv02_objective_versions.profile_id and a.id=any(c.account_ids)
      and not coalesce(c.profile_needs_review,false) and c.metadata->>'cv'='1'
      and c.status in ('draft','active','paused')
      and coalesce(c.metadata->'cv_close'->>'mode','')<>'simple')
);

drop policy if exists cv02_followers_select on public.cv02_follower_samples;
create policy cv02_followers_select on public.cv02_follower_samples for select to authenticated
using ((select auth.uid())=user_id);
drop policy if exists cv02_followers_insert on public.cv02_follower_samples;
create policy cv02_followers_insert on public.cv02_follower_samples for insert to authenticated with check (
  (select auth.uid())=user_id and source='manual'
  and exists(select 1 from pg_catalog.pg_timezone_names tz where tz.name=cv02_follower_samples.timezone)
  and sample_day<=(now() at time zone timezone)::date
  and exists(select 1 from public.social_accounts a where a.id=cv02_follower_samples.account_id
    and a.user_id=cv02_follower_samples.user_id and a.platform='instagram')
);

drop policy if exists cv02_records_select on public.cv02_objective_records;
create policy cv02_records_select on public.cv02_objective_records for select to authenticated
using ((select auth.uid())=user_id);
drop policy if exists cv02_records_insert on public.cv02_objective_records;
create policy cv02_records_insert on public.cv02_objective_records for insert to authenticated with check (
  (select auth.uid())=user_id
  and exists(select 1 from public.cv02_objective_versions g join public.campaigns c on c.id=g.campaign_id
    join public.social_accounts a on a.id=g.account_id
    where g.id=cv02_objective_records.objective_version_id and g.user_id=cv02_objective_records.user_id and g.source='manual'
      and c.user_id=g.user_id and a.user_id=g.user_id and a.platform=g.platform and a.id=any(c.account_ids)
      and c.profile_id=g.profile_id and not coalesce(c.profile_needs_review,false) and c.metadata->>'cv'='1'
      and coalesce(c.metadata->'cv_close'->>'mode','')<>'simple'
      and (c.status in ('active','paused') or (c.status='ended' and c.metadata->'cv_close'->>'mode'='review'))
      and cv02_objective_records.recorded_day=(now() at time zone g.timezone)::date
      and cv02_objective_records.event_day>=g.effective_from
      and ((g.objective in ('linkedin_authority','relationship') and cv02_objective_records.state in ('qualified','rejected','pending') and cv02_objective_records.revenue_minor is null)
        or (g.objective='b2b_opportunity' and cv02_objective_records.state in ('accepted','rejected','pending') and cv02_objective_records.revenue_minor is null)
        or (g.objective='formation_sale' and (cv02_objective_records.state='paid'
          or (cv02_objective_records.state='refunded' and cv02_objective_records.revenue_minor is not distinct from 0)
          or (cv02_objective_records.state in ('rejected','pending') and cv02_objective_records.revenue_minor is null))))
  )
);

drop policy if exists cv02_recon_select on public.cv02_reconciliations;
create policy cv02_recon_select on public.cv02_reconciliations for select to authenticated
using ((select auth.uid())=user_id);
drop policy if exists cv02_recon_insert on public.cv02_reconciliations;
create policy cv02_recon_insert on public.cv02_reconciliations for insert to authenticated with check (
  (select auth.uid())=user_id
  and exists(select 1 from public.cv02_objective_versions g join public.campaigns c on c.id=g.campaign_id
    join public.social_accounts a on a.id=g.account_id
    where g.id=cv02_reconciliations.objective_version_id and g.user_id=cv02_reconciliations.user_id
      and g.source='manual' and g.objective<>'instagram_growth'
      and c.user_id=g.user_id and a.user_id=g.user_id and a.platform=g.platform and a.id=any(c.account_ids)
      and c.profile_id=g.profile_id and not coalesce(c.profile_needs_review,false) and c.metadata->>'cv'='1'
      and coalesce(c.metadata->'cv_close'->>'mode','')<>'simple'
      and (c.status in ('active','paused') or (c.status='ended' and c.metadata->'cv_close'->>'mode'='review'))
      and cv02_reconciliations.period_from>=g.effective_from
      and cv02_reconciliations.checked_day=(now() at time zone g.timezone)::date)
);
commit;
