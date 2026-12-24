-- Apenas leitura. Definir hive.owner e hive.brand localmente na sessão autorizada.
-- Sem ambos os parâmetros o escopo fica vazio.
with scope as materialized(select user_id,brand_id,public.concept_catalog_161(user_id,brand_id) catalog from public.knowledge_cycles where user_id=nullif(current_setting('hive.owner',true),'')::uuid and brand_id=nullif(current_setting('hive.brand',true),'')::uuid), checked as (
  select j.id,jsonb_array_length(j.payload->'bases') n, jsonb_array_length(p.eligible) eligible_n, jsonb_array_length(p.comparison) compare_n, exists(select 1 from jsonb_array_elements(p.eligible) b join public.knowledge_decisions d on d.target=(b->>'id')::uuid where d.user_id=j.user_id and d.brand_id=j.brand_id and d.state='pending') leak
  from scope sc join public.concept_jobs j using(user_id,brand_id) cross join lateral (select coalesce(jsonb_agg(item order by pos) filter(where not locked),'[]'::jsonb) as eligible,
   coalesce(jsonb_agg(jsonb_build_object('title',item->>'title','thesis',left(item->>'thesis',350),
     'pending',pending_title) order by pos) filter(where locked and visible),'[]'::jsonb) as comparison
  from (
    select current_base.item, b.pos, kd.title pending_title,current_base.item is not null as visible,
      kd.id is not null or current_base.item is distinct from b.item as locked
    from jsonb_array_elements(j.payload->'bases') with ordinality b(item,pos)
    left join jsonb_array_elements(catalog) current_base(item) on current_base.item->>'id'=b.item->>'id'
    left join lateral (
      select d.id,d.title from public.knowledge_decisions d where d.user_id=j.user_id and d.brand_id=j.brand_id
      and d.state='pending' and d.target=(b.item->>'id')::uuid order by d.created_at,d.id limit 1
    ) kd on true
  ) flags) p where j.state='ready'
) select count(*) as tested,sum(n) total,sum(eligible_n) usable,sum(compare_n) reference_only,count(*) filter(where n<>eligible_n+compare_n) missing,count(*) filter(where eligible_n=0) without_target,count(*) filter(where leak) leaked from checked;

with scope as (select user_id,brand_id from public.knowledge_cycles where user_id=nullif(current_setting('hive.owner',true),'')::uuid and brand_id=nullif(current_setting('hive.brand',true),'')::uuid)
select sim.* from scope sc cross join lateral (
  with candidates as materialized (
    (select x.id,x.created_at from public.concept_jobs x where x.user_id=sc.user_id and x.brand_id=sc.brand_id
      and x.state='ready' and x.available_at<=now() order by x.created_at,x.id limit 48)
    union
    (select x.id,x.created_at from public.concept_jobs x where x.user_id=sc.user_id and x.brand_id=sc.brand_id
      and x.state='ready' and x.available_at<=now() order by x.created_at desc,x.id desc limit 16)
  ), recent as materialized (
    select x.payload->'sources' sources from public.concept_attempts a join public.concept_jobs x on x.id=a.job_id
    where x.user_id=sc.user_id and x.brand_id=sc.brand_id order by a.started_at desc,a.id desc limit 12
  ), seen as materialized (
    select distinct e->>'id' sid,e->>'revision' rev from recent r cross join lateral jsonb_array_elements(r.sources) e
  ), scored as (
    select c.id,c.created_at,count(*) n,count(s.sid) reused from candidates c join public.concept_jobs x on x.id=c.id
    cross join lateral jsonb_array_elements(x.payload->'sources') e
    left join seen s on s.sid=e->>'id' and s.rev=e->>'revision'
    group by c.id,c.created_at
  )
  select (select count(*) from scored) candidates, (select reused from scored order by created_at,id limit 1) prev_reused,
   (select n from scored order by created_at,id limit 1) prev_n, r.reused new_reused,r.n new_n from scored r order by case when mod((select count(*) from public.concept_attempts a
    join public.concept_jobs z on z.id=a.job_id where z.user_id=sc.user_id and z.brand_id=sc.brand_id),4)=3
    then 0 else r.reused-r.n end,r.created_at,r.id limit 1
) sim;

with scope as (select user_id,brand_id from public.knowledge_cycles where user_id=nullif(current_setting('hive.owner',true),'')::uuid and brand_id=nullif(current_setting('hive.brand',true),'')::uuid),
log as (
  select a.outcome,a.tokens,a.id,j.state,
  case when a.outcome='rejected' then coalesce(a.result->>'reason', case when exists(
    select from public.knowledge_decisions d where d.user_id=j.user_id and d.brand_id=j.brand_id
    and d.target::text=a.result->>'target' and d.created_at<=a.started_at
    and (d.decided_at is null or d.decided_at>a.started_at)) then 'historical_pending_target' else 'unknown' end) end as reason,
  costs.usd
  from scope sc join public.concept_jobs j using(user_id,brand_id)
  join public.concept_attempts a on a.job_id=j.id
  left join lateral (select sum(e.cost_usd) usd from public.usage_events e where e.user_id=j.user_id
    and e.metadata->>'run_id'=a.id::text and e.metadata->>'action'='conceptual_synthesis') costs on true
  where a.started_at>now()-interval '30 days'
)
select outcome,reason,state,count(*) attempts,sum(tokens) tokens,round(sum(usd),6) usd,count(*) filter(where usd is null) without_cost
from log group by 1,2,3 order by 1,2,3;
