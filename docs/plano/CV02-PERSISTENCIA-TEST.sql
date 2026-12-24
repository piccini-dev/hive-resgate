\set ON_ERROR_STOP on
-- ENSAIO EXCLUSIVO: cluster PostgreSQL descartável, local, banco vazio hive_cv02_isolated.
-- Jamais apontar PGHOST ou credenciais para Bee/Supabase. Nenhum dado real.
\if :{?CV02_ISOLATED}
\else
  \echo 'ABORTADO: falta confirmação -v CV02_ISOLATED=YES.'
  \quit 3
\endif
select (:'CV02_ISOLATED'='YES'
  and current_database()='hive_cv02_isolated'
  and (inet_server_addr() is null or inet_server_addr() in ('127.0.0.1'::inet,'::1'::inet))
  and not exists(select 1 from pg_catalog.pg_tables where schemaname in ('public','auth'))
  and not exists(select 1 from pg_namespace where nspname='auth')
  and not exists(select 1 from pg_roles where rolname in ('anon','authenticated'))) as cv02_safe \gset
\if :cv02_safe
  \echo 'Ambiente local vazio confirmado.'
\else
  \echo 'ABORTADO: ambiente não é o cluster descartável esperado.'
  \quit 3
\endif

create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth,public to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;

create table public.social_accounts(id uuid primary key,user_id uuid not null,platform text not null);
create table public.campaigns(id uuid primary key,user_id uuid not null,profile_id uuid,account_ids uuid[] not null,
  profile_needs_review boolean not null default false,metadata jsonb not null,status text not null);
alter table public.social_accounts enable row level security;
alter table public.campaigns enable row level security;
grant select on public.social_accounts,public.campaigns to authenticated;
create policy test_accounts on public.social_accounts for select to authenticated using (auth.uid()=user_id);
create policy test_campaigns on public.campaigns for select to authenticated using (auth.uid()=user_id);
insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.social_accounts values
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','instagram'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','instagram'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000001','linkedin');
insert into public.campaigns values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',array['00000000-0000-4000-8000-000000000011']::uuid[],false,'{"cv":1}','active'),
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000032',array['00000000-0000-4000-8000-000000000012']::uuid[],false,'{"cv":1}','active'),
 ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',array['00000000-0000-4000-8000-000000000011']::uuid[],false,'{}','active'),
 ('00000000-0000-4000-8000-000000000024','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000031',array['00000000-0000-4000-8000-000000000011']::uuid[],false,'{"cv":1,"cv_close":{"mode":"simple"}}','ended');

\ir CV02-PERSISTENCIA.sql
-- Reaplicação proposta deve ser idempotente.
\ir CV02-PERSISTENCIA.sql

create function public.cv02_assert(ok boolean, label text) returns void language plpgsql as
$$ begin if ok is distinct from true then raise exception 'FALHOU: %',label; end if; raise notice 'OK: %',label; end $$;
create function public.cv02_expect_denied(statement text, label text) returns void language plpgsql as
$$ begin
  begin
    execute statement;
    raise exception 'FALHOU (era para negar): %',label;
  exception when insufficient_privilege then
    raise notice 'OK (negado): %',label;
  end;
end $$;
grant execute on function public.cv02_assert(boolean,text),public.cv02_expect_denied(text,text) to authenticated,anon;

-- Metas históricas fictícias criadas pelo dono do cluster, jamais por usuário da aplicação;
-- necessárias para testar reconciliações de uma janela encerrada sem manipular o relógio.
insert into public.cv02_objective_versions
(id,user_id,campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from,currency)
values
 ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011','instagram',1,'relationship','manual','critério fictício','regra fictícia','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date-7,null),
 ('00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000012','instagram',1,'relationship','manual','critério fictício','regra fictícia','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date-7,null),
 ('00000000-0000-4000-8000-000000000043','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000024','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011','instagram',1,'relationship','manual','critério fictício','regra fictícia','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date-7,null),
 ('00000000-0000-4000-8000-000000000044','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011','instagram',2,'formation_sale','orders','critério fictício','regra fictícia','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date-7,'BRL');

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select public.cv02_assert((select count(*)=3 from public.cv02_objective_versions),'dono A só vê suas versões');
insert into public.cv02_objective_versions
(id,campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from,target_count)
values ('00000000-0000-4000-8000-000000000045','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011','instagram',3,'instagram_growth','manual','saldo','conta','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date,0);
select public.cv02_assert((select target_count=0 and user_id=auth.uid() from public.cv02_objective_versions where id='00000000-0000-4000-8000-000000000045'),'meta zero e dono do servidor');

select public.cv02_expect_denied($q$ insert into public.cv02_objective_versions
(campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from)
values ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000012','instagram',2,'instagram_growth','manual','saldo','conta','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date) $q$,'meta em campanha de outro dono');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_versions
(campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from)
values ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000013','linkedin',4,'relationship','manual','critério','regra','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date) $q$,'conta própria mas não vinculada');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_versions
(campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from)
values ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000011','instagram',4,'instagram_growth','manual','saldo','conta','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date) $q$,'perfil não vinculado');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_versions
(campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from)
values ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011','instagram',1,'instagram_growth','manual','saldo','conta','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date) $q$,'campanha legada');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_versions
(campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from)
values ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000011','instagram',4,'instagram_growth','manual','saldo','conta','America/Sao_Paulo',(now() at time zone 'America/Sao_Paulo')::date-1) $q$,'meta retroativa');

insert into public.cv02_follower_samples(account_id,source,sample_day,timezone,followers,evidence_ref)
values ('00000000-0000-4000-8000-000000000011','manual',(now() at time zone 'America/Sao_Paulo')::date,'America/Sao_Paulo',0,'proof-0');
select public.cv02_assert((select count(*)=1 and min(followers)=0 from public.cv02_follower_samples),'ponto manual zero');
select public.cv02_expect_denied($q$ insert into public.cv02_follower_samples(account_id,source,sample_day,timezone,followers,evidence_ref)
values ('00000000-0000-4000-8000-000000000011','instagram_api',(now() at time zone 'America/Sao_Paulo')::date,'America/Sao_Paulo',100,'fake') $q$,'falsa integração Instagram');
select public.cv02_expect_denied($q$ insert into public.cv02_follower_samples(account_id,source,sample_day,timezone,followers,evidence_ref)
values ('00000000-0000-4000-8000-000000000012','manual',(now() at time zone 'America/Sao_Paulo')::date,'America/Sao_Paulo',100,'wrong') $q$,'conta de outro dono');
select public.cv02_expect_denied($q$ insert into public.cv02_follower_samples(account_id,source,sample_day,timezone,followers,evidence_ref)
values ('00000000-0000-4000-8000-000000000011','manual',(now() at time zone 'America/Sao_Paulo')::date+1,'America/Sao_Paulo',100,'future') $q$,'futuro');
select public.cv02_expect_denied($q$ insert into public.cv02_follower_samples(user_id,account_id,source,sample_day,timezone,followers,evidence_ref)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','manual',(now() at time zone 'America/Sao_Paulo')::date,'America/Sao_Paulo',100,'owner') $q$,'dono não pode ser informado pelo cliente');

insert into public.cv02_objective_records(objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed)
values ('00000000-0000-4000-8000-000000000041','ev','person',(now() at time zone 'America/Sao_Paulo')::date-1,(now() at time zone 'America/Sao_Paulo')::date,'proof','qualified',true);
insert into public.cv02_reconciliations(objective_version_id,period_from,period_to,checked_day,complete,receipt_ref)
values ('00000000-0000-4000-8000-000000000041',(now() at time zone 'America/Sao_Paulo')::date-7,(now() at time zone 'America/Sao_Paulo')::date,(now() at time zone 'America/Sao_Paulo')::date,true,'receipt');
select public.cv02_assert((select count(*)=1 from public.cv02_objective_records),'evento manual confirmado');
select public.cv02_assert((select count(*)=1 from public.cv02_reconciliations),'reconciliação confirmada');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_records(objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed)
values ('00000000-0000-4000-8000-000000000042','ev','person',(now() at time zone 'America/Sao_Paulo')::date-1,(now() at time zone 'America/Sao_Paulo')::date,'proof','qualified',true) $q$,'evento em objetivo de outro dono');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_records(objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed)
values ('00000000-0000-4000-8000-000000000043','ev','person',(now() at time zone 'America/Sao_Paulo')::date-1,(now() at time zone 'America/Sao_Paulo')::date,'proof','qualified',true) $q$,'evento após encerramento simples');
select public.cv02_expect_denied($q$ insert into public.cv02_objective_records(objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed,revenue_minor)
values ('00000000-0000-4000-8000-000000000044','ev','order',(now() at time zone 'America/Sao_Paulo')::date-1,(now() at time zone 'America/Sao_Paulo')::date,'proof','paid',true,100) $q$,'falsa fonte comercial');
select public.cv02_expect_denied($q$ insert into public.cv02_reconciliations(objective_version_id,period_from,period_to,checked_day,complete,receipt_ref)
values ('00000000-0000-4000-8000-000000000043',(now() at time zone 'America/Sao_Paulo')::date-7,(now() at time zone 'America/Sao_Paulo')::date,(now() at time zone 'America/Sao_Paulo')::date,true,'receipt') $q$,'reconciliação após encerramento simples');

select public.cv02_expect_denied('update public.cv02_follower_samples set followers=100','sem UPDATE');
select public.cv02_expect_denied('delete from public.cv02_objective_versions','sem DELETE');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select public.cv02_assert((select count(*)=1 from public.cv02_objective_versions),'dono B só vê suas versões');
select public.cv02_assert((select count(*)=0 from public.cv02_follower_samples),'dono B não vê série de A');
select public.cv02_assert((select count(*)=0 from public.cv02_objective_records),'dono B não vê eventos de A');
select public.cv02_assert((select count(*)=0 from public.cv02_reconciliations),'dono B não vê reconciliações de A');

reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
select public.cv02_expect_denied('select * from public.cv02_objective_versions','anon sem SELECT');
select public.cv02_expect_denied('select * from public.cv02_follower_samples','anon sem série');
reset role;
\echo 'CV02_SQL_RLS_OK: ensaio local concluído. Descartar o cluster de teste.'
