-- #201: aceleração isolada. Sem linha de configuração, o caminho legado permanece intacto.
create schema if not exists hive_ops;
revoke all on schema hive_ops from public, anon, authenticated;
create table if not exists hive_ops.concept_acceleration_161 (
 user_id uuid not null, brand_id uuid not null, mode text not null check(mode in ('pilot','active','paused')),
 started_at timestamptz not null, trial_until timestamptz not null check(trial_until>started_at),
 primary key(user_id,brand_id)
);
alter table hive_ops.concept_acceleration_161 enable row level security;
revoke all on hive_ops.concept_acceleration_161 from public, anon, authenticated;

-- US$ 1,50/M inclusive raciocínio: cobra TODOS os tokens ao preço de saída, conservador.
-- Reserva de 100 mil tokens por tentativa; falhas sem medição mantêm reserva.
create or replace function hive_ops.acceleration_gate_161(mode text, attempts bigint, calls_24h bigint, tokens bigint, no_contribution bigint, trial boolean)
returns text language sql immutable set search_path=pg_catalog as $$
 select case when mode='paused' or no_contribution>=20 then 'paused'
 when mode='pilot' and attempts>=1 then 'paused'
 when calls_24h>=100 or 3*(tokens+100000)>case when trial then 10000000 else 4000000 end then 'paused'
 else mode end
$$;
revoke all on function hive_ops.acceleration_gate_161(text,bigint,bigint,bigint,bigint,boolean) from public,anon,authenticated;

create or replace function hive_ops.acceleration_status_161(u uuid,b uuid)
returns text language plpgsql stable set search_path=pg_catalog,public,hive_ops as $$
declare c hive_ops.concept_acceleration_161; attempts bigint; calls_24h bigint; spent bigint; misses bigint; in_trial boolean;
begin
 select * into c from hive_ops.concept_acceleration_161 where user_id=u and brand_id=b;
 if not found then return 'legacy';end if;
 in_trial:=now()<c.trial_until;
 select count(*),count(*) filter(where a.started_at>now()-interval '24 hours'),
 coalesce(sum(a.tokens) filter(where a.started_at>=case when in_trial then c.started_at else greatest(c.trial_until,now()-interval '30 days') end),0)
 into attempts,calls_24h,spent
 from public.concept_attempts a join public.concept_jobs j on j.id=a.job_id
 where j.user_id=u and j.brand_id=b and j.payload->>'authorial'='true' and a.started_at>=c.started_at;
 select count(*) into misses from (
 select a.outcome from public.concept_attempts a join public.concept_jobs j on j.id=a.job_id where j.user_id=u and j.brand_id=b
 and j.payload->>'authorial'='true' and a.started_at>=c.started_at and a.finished_at is not null
 order by a.started_at desc,a.id desc limit 20
 ) last20 where outcome not in ('pending','automatic','approved');
 return hive_ops.acceleration_gate_161(c.mode,attempts,calls_24h,spent,misses,in_trial);
end $$;
revoke all on function hive_ops.acceleration_status_161(uuid,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.claim_concept_161()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare j public.concept_jobs; sc public.knowledge_cycles; aid uuid; calls int; total int; catalog jsonb; eligible jsonb; comparison jsonb; accel text;
begin
 if not pg_try_advisory_xact_lock(161,161) then return null; end if;
 -- Um lease expirado continua debitado. Nunca repetir uma decisão já gravada.
 with lost as (update public.concept_attempts set finished_at=now(),outcome='expired' where finished_at is null and started_at<now()-interval '10 minutes' returning job_id)
 update public.concept_jobs lease set state=case when coalesce(lease.payload->>'simulate','false')<>'true' and (select count(*) from public.concept_attempts a where a.job_id=lease.id)<2 then 'ready' else 'failed' end
 from lost where lease.id=lost.job_id and lease.state='running';
 for sc in select * from public.knowledge_cycles c where synthesis_enabled and public.concept_editor_161(c.user_id,c.brand_id)
 and exists(select from public.user_settings s where s.user_id=c.user_id and nullif(trim(s.gemini_api_key),'') is not null)
 and exists(select from public.concept_jobs x where x.user_id=c.user_id and x.brand_id=c.brand_id and x.state='ready' and x.available_at<=now())
 and not exists(select from public.concept_jobs x where x.user_id=c.user_id and x.brand_id=c.brand_id and x.state='running')
 order by (select min(created_at) from public.concept_jobs x where x.user_id=c.user_id and x.brand_id=c.brand_id and x.state='ready')
 for update skip locked loop
  accel:=hive_ops.acceleration_status_161(sc.user_id,sc.brand_id);
  if accel='paused' then continue;end if;
  select count(*),coalesce(sum(a.tokens),0) into calls,total from public.concept_attempts a join public.concept_jobs x on x.id=a.job_id
  where x.user_id=sc.user_id and x.brand_id=sc.brand_id and a.started_at>now()-interval '24 hours';
  if accel='legacy' and (calls>=sc.daily_calls_161 or total+70000>sc.daily_tokens_161) then
    update public.knowledge_cycles set opportunity_state='budget' where user_id=sc.user_id and brand_id=sc.brand_id; continue;
  end if;
  -- Janela limitada. Uma em quatro reservas mantém a ordem de chegada.
  with candidates as materialized (
    (select x.id,x.created_at from public.concept_jobs x where x.user_id=sc.user_id and x.brand_id=sc.brand_id
      and x.state='ready' and x.available_at<=now() and (accel='legacy' or (x.payload->>'authorial'='true' and x.payload->>'engine'='authorial-v2' and (accel='pilot')=(x.payload->>'simulate'='true'))) order by x.created_at,x.id limit 48)
    union
    (select x.id,x.created_at from public.concept_jobs x where x.user_id=sc.user_id and x.brand_id=sc.brand_id
      and x.state='ready' and x.available_at<=now() and (accel='legacy' or (x.payload->>'authorial'='true' and x.payload->>'engine'='authorial-v2' and (accel='pilot')=(x.payload->>'simulate'='true'))) order by x.created_at desc,x.id desc limit 16)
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
  select x.* into j from scored r join public.concept_jobs x on x.id=r.id
   where x.user_id=sc.user_id and x.brand_id=sc.brand_id and x.state='ready' and x.available_at<=now()
   order by case when mod((select count(*) from public.concept_attempts a
    join public.concept_jobs z on z.id=a.job_id where z.user_id=sc.user_id and z.brand_id=sc.brand_id),4)=3
    then 0 when x.payload->>'authorial'='true' then -50 else r.reused-r.n end,r.created_at,r.id limit 1 for update of x skip locked;
  if not found then continue; end if;
  if exists(select from jsonb_array_elements(j.payload->'sources') e where not exists(
    select from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=sc.user_id and d.brand_id=sc.brand_id and not d.archived
    where k.id=(e->>'id')::uuid and k.user_id=sc.user_id and k.brand_id=sc.brand_id and k.status='active'
      and not exists(select from public.knowledge_reviews vr where vr.discovery_id=k.id and vr.blocked)
      and public.concept_facts_161(k)=e-'revision'))
    then update public.concept_jobs set state='stale' where id=j.id;continue;end if;
  -- A fotografia original continua intacta e a conclusão revalida a versão.
  catalog:=public.concept_catalog_161(j.user_id,j.brand_id);
  if j.payload->>'authorial'='true' and (public.authorial_check(j,array(select (e->>'id')::uuid from jsonb_array_elements(j.payload->'sources') e)) is not true
   or not (j.payload->'bases' @> catalog and catalog @> (j.payload->'bases'))) then
   update public.concept_jobs set state='stale' where id=j.id; continue;
  end if;
  select coalesce(jsonb_agg(item order by pos) filter(where not locked),'[]'::jsonb) as eligible,
   coalesce(jsonb_agg(jsonb_build_object('title',item->>'title','thesis',left(item->>'thesis',350),
     'pending',pending_title) order by pos) filter(where locked and visible),'[]'::jsonb) as comparison
  into eligible,comparison
  from (
    select current_base.item, b.pos, kd.title pending_title,current_base.item is not null as visible,
      kd.id is not null or current_base.item is distinct from b.item as locked
    from jsonb_array_elements(j.payload->'bases') with ordinality b(item,pos)
    left join jsonb_array_elements(catalog) current_base(item) on current_base.item->>'id'=b.item->>'id'
    left join lateral (
      select d.id,d.title from public.knowledge_decisions d where d.user_id=j.user_id and d.brand_id=j.brand_id
      and d.state='pending' and d.target=(b.item->>'id')::uuid order by d.created_at,d.id limit 1
    ) kd on true
  ) flags;
  -- Mostrar também títulos pendentes que não pertencem às bases mais próximas do lote.
  if j.payload->>'authorial'='true' then
  comparison:=comparison||coalesce((select jsonb_agg(jsonb_build_object('title',left(t.title,180),'thesis',left(t.thesis,240),'pending',left(t.title,180)))
    from (select kd.title,kd.thesis from public.knowledge_decisions kd
     where kd.user_id=j.user_id and kd.brand_id=j.brand_id and kd.state='pending'
     and not exists(select from jsonb_array_elements(comparison) old where old->>'pending'=kd.title)
     order by kd.created_at desc,kd.id limit 12)t),'[]'::jsonb);
  end if;
  update public.concept_jobs set state='running' where id=j.id;
  insert into public.concept_attempts(job_id,tokens) values(j.id,case when accel='legacy' then 70000 else 100000 end) returning id into aid;
  return jsonb_build_object('run_id',aid,'user_id',j.user_id,'input',j.payload || jsonb_build_object('bases',eligible,'comparison_only',comparison));
 end loop;
 return null;
end $function$;

CREATE OR REPLACE FUNCTION public.plan_concepts_161(u uuid, b uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare anchor record; src jsonb; catalog jsonb; nearby jsonb; sig text; ctx text; n int; feedback jsonb; jobs int:=0; ident text; capacity int; quota int;preview boolean; accel text;
begin
 if not public.concept_editor_161(u,b) then return 'disabled'; end if;
 perform pg_advisory_xact_lock(hashtext(u::text),hashtext(b::text));
 insert into public.concept_memory(user_id,brand_id,source_id,revision,fingerprint,facts)
 select u,b,k.id,coalesce(old.revision,0)+1,md5(f.data::text),f.data
 from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=u and d.brand_id=b and not d.archived
 cross join lateral(select public.concept_facts_161(k) data) f
 left join lateral(select revision,fingerprint from public.concept_memory where source_id=k.id and user_id=u and brand_id=b order by revision desc limit 1) old on true
 where k.user_id=u and k.brand_id=b and k.status='active' and k.concept_version_id is null and k.kind is not null and length(trim(k.summary))>=20
 and old.fingerprint is distinct from md5(f.data::text) order by k.id limit 180 on conflict do nothing;
 get diagnostics n=row_count;
 if n>0 then
   update public.concept_memory set processed_at=null where user_id=u and brand_id=b and processed_at is not null and processed_at<now()-interval '1 day'
    and not exists(select from public.concept_jobs j where j.user_id=u and j.brand_id=b and j.payload->'sources' @> jsonb_build_array(jsonb_build_object('id',source_id,'revision',revision)));
 end if;
 accel:=hive_ops.acceleration_status_161(u,b);
 if accel='paused' then return 'waiting'; end if;
 -- Indexar sempre. Com estoque para dois dias, reduzir novas sínteses a uma por dia.
 -- Não consumir âncoras quando a janela estiver cheia. Nunca aumentar o orçamento.
 select least(c.daily_calls_161,c.daily_tokens_161/70000) into capacity
 from public.knowledge_cycles c where c.user_id=u and c.brand_id=b and c.synthesis_enabled;
 if accel<>'legacy' and capacity is not null then capacity:=100; end if;
 if coalesce(capacity,0)<1 then return case when n>0 then 'indexing' else 'waiting' end; end if;
 select case when count(*)>=2*capacity then 1 else 2*capacity end into quota
 from public.concept_jobs x where x.user_id=u and x.brand_id=b and x.state in ('ready','running');
 select quota-count(*) into quota from public.concept_jobs x where x.user_id=u and x.brand_id=b
   and x.created_at>now()-interval '24 hours';
 if accel<>'legacy' then quota:=1; end if;
 if quota<=0 then return case when n>0 then 'indexing' else 'waiting' end; end if;
 catalog:=public.concept_catalog_161(u,b);
 select concat_ws(' ',name,essence) into ident from public.brands where id=b;
 -- Trilha autoral opcional. Não consumir mais chamadas nem ultrapassar a cota de entrada da etapa A.
 if exists(select from public.authorial_scope a where a.user_id=u and a.brand_id=b and a.enabled)
 and jsonb_array_length(catalog)<=32
 and not exists(select from public.concept_jobs j where j.user_id=u and j.brand_id=b and j.payload->>'authorial'='true' and j.state in ('ready','running')) then
   with works as materialized (
     select a.document_id,a.priority,a.revision,a.simulate,
       (select max(j.created_at) from public.concept_jobs j where j.user_id=u and j.brand_id=b and j.payload->>'authorial'='true'
       and j.payload#>>'{sources,0,document_id}'=d.id::text) last_seen
     from public.authorial_scope a join public.knowledge_documents d on d.id=a.document_id and d.user_id=u and d.brand_id=b and not d.archived
     where a.user_id=u and a.brand_id=b and a.enabled and a.revision=public.authorial_revision(d)
       and (accel='legacy' or (accel='pilot' and a.simulate and not a.allow_apply) or (accel='active' and not a.simulate))
       and (not a.simulate or not exists(select from public.concept_jobs past where past.user_id=u and past.brand_id=b
        and past.payload->>'authorial'='true' and past.payload->>'simulate'='true' and past.payload->>'document_revision'=a.revision and (accel='legacy' or past.payload->>'engine'='authorial-v2')))
       and coalesce(d.metadata->>'category','') not in ('brand-voice','exemplos-posts','cases-clientes','pilares-conteudo')
   ), available as materialized (
    select k.id,w.*,m.facts||jsonb_build_object('revision',m.revision) item,ch.chunk_index,k.tags,
    row_number() over(partition by lower(trim(k.excerpt)) order by w.priority desc,k.id) seq
    from works w join public.knowledge_discoveries k on k.document_id=w.document_id and k.user_id=u and k.brand_id=b
     join public.knowledge_chunks ch on ch.id=k.chunk_id and ch.user_id=u and ch.document_id=w.document_id
     join lateral(select revision,facts from public.concept_memory where user_id=u and brand_id=b and source_id=k.id order by revision desc limit 1)m on true
    where k.status='active' and k.content_id is null and k.concept_version_id is null and k.kind in ('conceito','pergunta','pratica')
     and length(trim(k.excerpt))>=40 and position(lower(trim(k.excerpt)) in lower(ch.content))>0 and m.facts=public.concept_facts_161(k)
     and not exists(select from public.knowledge_reviews r where r.discovery_id=k.id and r.blocked)
     and not exists(select from public.content_piece_plans p where p.discovery_ids @> array[k.id] and p.status in ('planned','produced'))
     and not exists(select from public.knowledge_decisions r where r.user_id=u and r.brand_id=b and r.state='pending' and r.ids @> array[k.id])
     and not exists(select from public.concept_jobs j where j.user_id=u and j.brand_id=b and j.payload->>'authorial'='true'
       and j.payload->>'document_revision'=w.revision and (j.payload->>'simulate')::boolean=w.simulate
       and (j.state<>'stale' or j.created_at>now()-interval '24 hours')
       and (j.state not in ('automatic','approved','adjusted','pending') or
         exists(select from public.concept_attempts aa where aa.job_id=j.id and aa.result->'ids' ? k.id::text))
       and j.payload->'sources' @> jsonb_build_array(jsonb_build_object('id',k.id,'revision',m.revision)))
   ), chosen as (
    select * from available where seq=1 and document_id=(select document_id from available where seq=1 order by priority desc,last_seen nulls first,document_id limit 1)
    order by chunk_index,id limit 8
   )
   select jsonb_agg(item order by chunk_index,id),min(revision),bool_or(simulate) into src,sig,preview from chosen;
   if src is not null then
    ctx:=md5(src#>>'{0,document_id}');
    select coalesce(jsonb_agg(x),'[]') into feedback from (
      select j.state,left(k.title,120) title,left(k.thesis,300) thesis from public.concept_jobs j join public.knowledge_decisions k on k.id=j.decision_id
      where j.user_id=u and j.brand_id=b and j.context_key=ctx and j.state in ('approved','adjusted','dismissed','undone') order by k.decided_at desc limit 4)x;
    insert into public.concept_jobs(user_id,brand_id,signature,context_key,payload)
    values(u,b,md5((case when accel='legacy' then 'authorial-v1' else 'authorial-v2' end)||sig||src::text||preview::text||catalog::text),ctx,jsonb_build_object('profile','Marca','identity',left(ident,900),
     'authorial',true,'engine',case when accel='legacy' then 'authorial-v1' else 'authorial-v2' end,'simulate',preview,'document_revision',sig,'sources',src,'bases',catalog,'feedback',feedback)) on conflict do nothing;
    if found then return 'ready';end if;
   end if;
 end if;
 if accel<>'legacy' then return 'waiting';end if;
 for anchor in
   select m.source_id,m.revision,k.tags,k.title,ch.embedding from public.concept_memory m
    join public.knowledge_discoveries k on k.id=m.source_id and k.user_id=u and k.brand_id=b and k.status='active'
    join public.knowledge_documents d on d.id=k.document_id and not d.archived and d.brand_id=b and d.user_id=u
    left join public.knowledge_chunks ch on ch.id=k.chunk_id and ch.user_id=u and ch.document_id=d.id
   where m.user_id=u and m.brand_id=b and m.processed_at is null and m.revision=(select max(r.revision) from public.concept_memory r where r.user_id=u and r.brand_id=b and r.source_id=m.source_id) and m.facts=public.concept_facts_161(k)
   order by (m.recorded_at>now()-interval '24 hours') desc,m.recorded_at,m.source_id limit 6
 loop
   with pool as (
     select k.id,k.document_id,k.kind,m.revision,m.facts,md5(regexp_replace(lower(k.summary),'[^[:alnum:]]','','g')) f,
      case when ch.embedding is not null and anchor.embedding is not null then
       1-(ch.embedding operator(public.<=>) anchor.embedding) else 0 end sim,
      (select count(*) from (select lower(trim(t)) from unnest(k.tags)t intersect select lower(trim(t)) from unnest(anchor.tags)t)z) same
     from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and not d.archived and d.user_id=u and d.brand_id=b
     left join public.knowledge_chunks ch on ch.id=k.chunk_id and ch.user_id=u and ch.document_id=d.id
     join lateral(select revision,facts from public.concept_memory where user_id=u and brand_id=b and source_id=k.id order by revision desc limit 1)m on true
     where k.user_id=u and k.brand_id=b and k.status='active' and m.facts=public.concept_facts_161(k)
      and not exists(select from public.knowledge_reviews r where r.discovery_id=k.id and r.blocked)
   ), distinct_pool as (
    select distinct on(f) * from pool where same>=2 or sim between 0.76 and 1.00001 or id=anchor.source_id
    order by f,(id=anchor.source_id) desc,sim desc,id
   ), ranked as (
    select *,row_number() over(partition by document_id order by (id=anchor.source_id) desc,sim desc,same desc,id) seq from distinct_pool
   ), chosen as (select * from ranked order by seq,(id=anchor.source_id) desc,sim desc,same desc,id limit 16)
   select jsonb_agg(facts||jsonb_build_object('revision',revision) order by id) into src from chosen
    having count(*)>=6 and count(distinct document_id)>=3 and count(distinct kind)>=3 and bool_or(id=anchor.source_id);
   update public.concept_memory set processed_at=now() where user_id=u and brand_id=b and source_id=anchor.source_id and revision=anchor.revision;
   if src is null then continue; end if;
   sig:=md5(src::text);
   if exists(select from public.concept_jobs j where j.user_id=u and j.brand_id=b and (j.signature=sig or
    (select count(*) from jsonb_array_elements(j.payload->'sources') old join jsonb_array_elements(src) fresh on old=fresh)>=0.8*jsonb_array_length(src))) then continue; end if;
   select coalesce(jsonb_agg(item order by relevance desc),'[]') into nearby from (
    select item,ts_rank(to_tsvector('portuguese',concat_ws(' ',item->>'title',item->>'thesis')),
      plainto_tsquery('portuguese',anchor.title))+
      (select count(*) from unnest(anchor.tags)t where to_tsvector('portuguese',item->>'thesis')@@plainto_tsquery('portuguese',t)) relevance
    from jsonb_array_elements(catalog)item order by relevance desc,item->>'id' limit 12) q;
   ctx:=md5(coalesce(array_to_string(array(select lower(x) from unnest(anchor.tags)x order by 1 limit 3),'|'),anchor.title));
   select coalesce(jsonb_agg(q),'[]') into feedback from (
    select j.state,left(k.title,120) title,left(k.thesis,300) thesis from public.concept_jobs j join public.knowledge_decisions k on k.id=j.decision_id
    where j.user_id=u and j.brand_id=b and j.context_key=ctx and j.state in ('approved','adjusted','dismissed','undone') order by k.decided_at desc limit 4)q;
   insert into public.concept_jobs(user_id,brand_id,signature,context_key,payload)
   values(u,b,sig,ctx,jsonb_build_object('profile','Marca','identity',left(ident,900),'sources',src,'bases',nearby,'feedback',feedback))
   on conflict do nothing;
   jobs:=jobs+1;
   exit when jobs>=least(2,quota);
 end loop;
 return case when jobs>0 then 'ready' when n>0 then 'indexing' else 'waiting' end;
end $function$;

-- Testes puros: nenhum dado real e nenhuma chamada ao modelo.
do $test$
begin
 if hive_ops.acceleration_gate_161('active',0,0,0,0,true)<>'active' then raise exception 'inicio'; end if;
 if hive_ops.acceleration_gate_161('active',100,100,0,0,true)<>'paused' then raise exception 'teto diario';end if;
 if hive_ops.acceleration_gate_161('active',99,99,0,0,true)<>'active' then raise exception 'limite inferior diario';end if;
 if hive_ops.acceleration_gate_161('active',10,10,3233333,0,true)<>'active' then raise exception 'reserva US$5 inferior';end if;
 if hive_ops.acceleration_gate_161('active',10,10,3233334,0,true)<>'paused' then raise exception 'reserva US$5 superior';end if;
 if hive_ops.acceleration_gate_161('active',10,10,1233333,0,false)<>'active' then raise exception 'reserva US$2 inferior';end if;
 if hive_ops.acceleration_gate_161('active',10,10,1233334,0,false)<>'paused' then raise exception 'reserva US$2 superior';end if;
 if hive_ops.acceleration_gate_161('active',20,20,0,20,true)<>'paused' then raise exception 'parada 20';end if;
 if hive_ops.acceleration_gate_161('active',19,19,0,19,true)<>'active' then raise exception '19 perdas';end if;
 if hive_ops.acceleration_gate_161('pilot',1,1,0,0,true)<>'paused' then raise exception 'pilot unico';end if;
 if hive_ops.acceleration_gate_161('paused',0,0,0,0,true)<>'paused' then raise exception 'pausa manual';end if;
end $test$;
