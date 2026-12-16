-- #159. Autorização administrativa pontual; preserva integralmente a rodada original.
begin;
create table if not exists public.knowledge_synthesis_retries (
 failed_run_id uuid primary key references public.knowledge_synthesis_runs(id) on delete cascade,
 authorized_at timestamptz not null default now(),
 reason text not null check(length(trim(reason)) between 10 and 500),
 retry_run_id uuid unique references public.knowledge_synthesis_runs(id) on delete cascade,
 check(retry_run_id is null or retry_run_id<>failed_run_id)
);
alter table public.knowledge_synthesis_retries enable row level security;
revoke all on public.knowledge_synthesis_retries from public,anon,authenticated,service_role;
create or replace function public.claim_knowledge_synthesis_151() returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare sc record; profiles jsonb; selected_profile uuid; src jsonb; bs jsonb; rid uuid; payload jsonb; retry_from uuid;
begin
 if not pg_try_advisory_xact_lock(151,151) then return null; end if;
 select c.user_id,c.brand_id into sc from public.knowledge_cycles c
 where c.synthesis_enabled
 and exists(select from public.brands br join public.workspace_members m on m.workspace_id=br.workspace_id
 where br.id=c.brand_id and m.user_id=c.user_id and br.status='active' and m.role<>'viewer')
 and exists(select from public.user_settings s where s.user_id=c.user_id and nullif(trim(s.gemini_api_key),'') is not null)
 -- A única exceção é uma tentativa falha, recente e expressamente autorizada.
 and not exists(select from public.knowledge_synthesis_runs r where r.user_id=c.user_id and r.brand_id=c.brand_id and r.started_at>now()-interval '7 days'
   and not (r.state='failed' and r.finished_at is not null
     and exists(select from public.knowledge_synthesis_retries a where a.failed_run_id=r.id and a.retry_run_id is null and a.authorized_at>=r.finished_at)
     and not exists(select from public.knowledge_synthesis_runs x where x.user_id=r.user_id and x.brand_id=r.brand_id and x.id<>r.id and x.started_at>now()-interval '7 days')))
 and not exists(select from public.knowledge_decisions k where k.user_id=c.user_id and k.brand_id=c.brand_id and k.kind='create' and k.state='pending')
 and (select count(*) from public.communication_profiles cp where cp.brand_id=c.brand_id and cp.status='active') between 1 and 8
 order by (select max(r.started_at) from public.knowledge_synthesis_runs r where r.user_id=c.user_id and r.brand_id=c.brand_id) nulls first,c.user_id,c.brand_id
 limit 1 for update of c skip locked;
 if not found then return null; end if;
 profiles:=public.synthesis_profiles_153(sc.brand_id);
 if jsonb_array_length(profiles)=1 then selected_profile:=(profiles->0->>'id')::uuid; end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]') into bs from (
 select c.id,c.profile_id,c.title,concat_ws(E'\n',v.body->>'frase',v.body->>'texto') thesis
 from public.contents c join public.communication_profiles cp on cp.id=c.profile_id
 join lateral(select x.body from public.content_base_versions x where x.content_id=c.id and x.user_id=sc.user_id and x.status='validated' order by x.ordinal desc limit 1)v on true
 where c.user_id=sc.user_id and cp.brand_id=sc.brand_id and cp.status='active' and c.status='validated'
 )q;
 if jsonb_array_length(bs)>24 then return null; end if;
 with pool as (
 select k.id,k.document_id,k.title,k.summary,k.kind,
 row_number() over(partition by k.document_id order by k.id) as seq,
 coalesce((select max(r.started_at) from public.knowledge_synthesis_runs r where r.user_id=sc.user_id and r.brand_id=sc.brand_id and r.snapshot->'sources' @> jsonb_build_array(jsonb_build_object('id',k.id))),'-infinity'::timestamptz) as last_seen
 from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=sc.user_id and d.brand_id=sc.brand_id and not d.archived
 where k.user_id=sc.user_id and k.brand_id=sc.brand_id and k.status='active' and k.content_id is null and k.kind is not null
 and length(trim(k.summary))>=20
 and not exists(select from public.knowledge_reviews v where v.discovery_id=k.id and v.blocked)
 and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
 and not exists(select from public.knowledge_decisions kd where kd.user_id=sc.user_id and kd.brand_id=sc.brand_id and kd.state in ('pending','dismissed','undone') and kd.ids @> array[k.id])
 ), chosen as(select * from pool order by last_seen,seq,id limit 48)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'document_id',document_id,'title',title,'summary',summary,'kind',kind) order by last_seen,seq,id),'[]') into src from chosen;
 if jsonb_array_length(src)<6 or (select count(distinct x->>'document_id') from jsonb_array_elements(src)x)<3 then return null; end if;
 payload:=jsonb_build_object('profile','Marca','identity','','profiles',profiles,'sources',src,'bases',bs);
 -- Só consome a autorização quando uma nova reserva é de fato criada.
 select r.id into retry_from from public.knowledge_synthesis_runs r
 join public.knowledge_synthesis_retries a on a.failed_run_id=r.id and a.retry_run_id is null and a.authorized_at>=r.finished_at
 where r.user_id=sc.user_id and r.brand_id=sc.brand_id and r.started_at>now()-interval '7 days'
   and r.state='failed' and r.finished_at is not null
 for update of a;
 if retry_from is null and exists(select from public.knowledge_synthesis_runs r
   where r.user_id=sc.user_id and r.brand_id=sc.brand_id and r.started_at>now()-interval '7 days') then return null; end if;
 insert into public.knowledge_synthesis_runs(user_id,brand_id,profile_id,snapshot) values(sc.user_id,sc.brand_id,selected_profile,payload) returning id into rid;
 if retry_from is not null then
   update public.knowledge_synthesis_retries set retry_run_id=rid where failed_run_id=retry_from and retry_run_id is null;
   if not found then raise exception 'Autorização de nova rodada já consumida'; end if;
 end if;
 return jsonb_build_object('run_id',rid,'user_id',sc.user_id,'input',payload);
end $$;
revoke all on function public.claim_knowledge_synthesis_151() from public,anon,authenticated;
grant execute on function public.claim_knowledge_synthesis_151() to service_role;
commit;
