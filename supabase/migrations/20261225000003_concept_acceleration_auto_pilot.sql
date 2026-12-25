-- #201: validação progressiva sem reabrir orçamento nem exigir intervenção entre lotes.
alter table hive_ops.concept_acceleration_161 add column if not exists auto_document uuid;
alter table hive_ops.concept_acceleration_161 add column if not exists auto_after timestamptz;
alter table hive_ops.concept_acceleration_161 add column if not exists activated_at timestamptz;
create or replace function hive_ops.pilot_valid_161(outcome text,q jsonb) returns boolean
language sql immutable set search_path=pg_catalog as $$
 select coalesce(outcome='waiting' and q->>'voice'='author' and q->>'action' in ('link','enrich','create')
 and q->'conflict'='false'::jsonb and jsonb_typeof(q->'ids')='array' and length(trim(q->>'distinction'))>=80,false)
$$;
revoke all on function hive_ops.pilot_valid_161(text,jsonb) from public,anon,authenticated;
create or replace function hive_ops.maybe_activate_authorial_161(u uuid,b uuid) returns boolean
language plpgsql set search_path=pg_catalog,public,hive_ops as $$
declare c hive_ops.concept_acceleration_161; job_id uuid; q jsonb; jrow public.concept_jobs; ids uuid[];
begin
 select * into c from hive_ops.concept_acceleration_161 where user_id=u and brand_id=b and mode='pilot' and auto_document is not null and auto_after is not null for update;
 if not found then return false;end if;
 select j.id,a.result into job_id,q from public.concept_jobs j join public.concept_attempts a on a.job_id=j.id
 where j.user_id=u and j.brand_id=b and j.payload->>'engine'='authorial-v2' and j.payload->>'simulate'='true'
 and j.payload#>>'{sources,0,document_id}'=c.auto_document::text and a.started_at>=c.auto_after and a.finished_at is not null
 and hive_ops.pilot_valid_161(a.outcome,a.result) and j.state='waiting' order by a.finished_at desc limit 1;
 if not found then return false;end if;
 select * into jrow from public.concept_jobs where id=job_id;
 select array_agg(x::uuid) into ids from jsonb_array_elements_text(q->'ids') x;
 if public.authorial_check(jrow,ids) is not true then return false;end if;
 -- Só a obra explicitamente habilitada, e somente após passar pelos mesmos validadores da aplicação.
 update public.authorial_scope a set simulate=false,allow_apply=true
 where a.user_id=u and a.brand_id=b and a.document_id=c.auto_document and a.enabled and a.simulate and not a.allow_apply
 and a.revision=jrow.payload->>'document_revision';
 if not found then return false;end if;
 update hive_ops.concept_acceleration_161 set mode='active',activated_at=now(),trial_until=now()+interval '7 days'
 where user_id=u and brand_id=b and mode='pilot';
 return found;
end $$;
revoke all on function hive_ops.maybe_activate_authorial_161(uuid,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.plan_concepts_161(u uuid, b uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare anchor record; src jsonb; catalog jsonb; nearby jsonb; sig text; ctx text; n int; feedback jsonb; jobs int:=0; ident text; capacity int; quota int;preview boolean; accel text; configured_doc uuid;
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
 perform hive_ops.maybe_activate_authorial_161(u,b);
 select auto_document into configured_doc from hive_ops.concept_acceleration_161 where user_id=u and brand_id=b;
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
       and (accel='legacy' or (accel='pilot' and a.simulate and not a.allow_apply and (configured_doc is null or a.document_id=configured_doc)) or (accel='active' and not a.simulate))
       and (not a.simulate or (accel='pilot' and configured_doc=a.document_id) or not exists(select from public.concept_jobs past where past.user_id=u and past.brand_id=b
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
       and j.payload->>'document_revision'=w.revision and ((j.payload->>'simulate')::boolean=w.simulate or (accel='active' and j.payload->>'simulate'='true' and j.state='rejected'))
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
do $test$
begin
 if hive_ops.pilot_valid_161('waiting',null) then raise exception 'espera vazia não ativa';end if;
 if hive_ops.pilot_valid_161('rejected',jsonb_build_object('voice','author','action','link','conflict',false,'ids',jsonb_build_array('x'),'distinction',repeat('a',90))) then raise exception 'rejeição não ativa';end if;
 if hive_ops.pilot_valid_161('waiting',jsonb_build_object('voice','other','action','link','conflict',false,'ids',jsonb_build_array('x'),'distinction',repeat('a',90))) then raise exception 'voz alheia não ativa';end if;
 if hive_ops.pilot_valid_161('waiting',jsonb_build_object('voice','author','action','link','conflict',true,'ids',jsonb_build_array('x'),'distinction',repeat('a',90))) then raise exception 'conflito não ativa';end if;
 if not hive_ops.pilot_valid_161('waiting',jsonb_build_object('voice','author','action','link','conflict',false,'ids',jsonb_build_array('x'),'distinction',repeat('a',90))) then raise exception 'simulação validada';end if;
end $test$;