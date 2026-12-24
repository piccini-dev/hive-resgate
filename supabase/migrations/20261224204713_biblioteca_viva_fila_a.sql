-- #198 · Biblioteca Viva A. Exige definições conhecidas e permissões restritas.

begin;

set local lock_timeout='3s';

set local statement_timeout='30s';

do $guard$
begin
 -- Mesma trava da reserva. Não atravessar uma análise em curso.
 if not pg_try_advisory_xact_lock(161,161) or exists(select from public.concept_jobs where state='running')
    or exists(select from public.concept_attempts where finished_at is null)
 then raise exception 'Análise em andamento. Tente novamente após a conclusão.'; end if;

 if md5(pg_get_functiondef('public.claim_concept_161()'::regprocedure)) not in ('28712c99a31483516a51b0908c6257a0','7759105373ebf76c6156188ede2cc49c')
    or has_function_privilege('anon','public.claim_concept_161()'::regprocedure,'execute')
    or has_function_privilege('authenticated','public.claim_concept_161()'::regprocedure,'execute')
    or has_function_privilege('service_role','public.claim_concept_161()'::regprocedure,'execute') is distinct from true
   then raise exception 'Versão ou permissões inesperadas em claim_concept_161(). Reavaliar.'; end if;

 if md5(pg_get_functiondef('public.finish_concept_161(uuid,text,text,integer,integer,jsonb)'::regprocedure)) not in ('c89bfe7a066b362839ff345dfb3db5cc','31ff5432e29e304512d713200c2bdd5f')
    or has_function_privilege('anon','public.finish_concept_161(uuid,text,text,integer,integer,jsonb)'::regprocedure,'execute')
    or has_function_privilege('authenticated','public.finish_concept_161(uuid,text,text,integer,integer,jsonb)'::regprocedure,'execute')
    or has_function_privilege('service_role','public.finish_concept_161(uuid,text,text,integer,integer,jsonb)'::regprocedure,'execute') is distinct from true
   then raise exception 'Versão ou permissões inesperadas em finish_concept_161(uuid,text,text,integer,integer,jsonb). Reavaliar.'; end if;

 if md5(pg_get_functiondef('public.plan_concepts_161(uuid,uuid)'::regprocedure)) not in ('240a312c494a7e1ce16f19b404c53d48','9840e45b6765a55b339bccb3b43c6e23')
    or has_function_privilege('anon','public.plan_concepts_161(uuid,uuid)'::regprocedure,'execute')
    or has_function_privilege('authenticated','public.plan_concepts_161(uuid,uuid)'::regprocedure,'execute')
    or has_function_privilege('service_role','public.plan_concepts_161(uuid,uuid)'::regprocedure,'execute') is distinct from false
   then raise exception 'Versão ou permissões inesperadas em plan_concepts_161(uuid,uuid). Reavaliar.'; end if;

end $guard$;

CREATE OR REPLACE FUNCTION public.claim_concept_161()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare j public.concept_jobs; sc public.knowledge_cycles; aid uuid; calls int; total int; catalog jsonb; eligible jsonb; comparison jsonb;
begin
 if not pg_try_advisory_xact_lock(161,161) then return null; end if;
 -- Um lease expirado continua debitado. Nunca repetir uma decisão já gravada.
 with lost as (update public.concept_attempts set finished_at=now(),outcome='expired' where finished_at is null and started_at<now()-interval '10 minutes' returning job_id)
 update public.concept_jobs lease set state=case when (select count(*) from public.concept_attempts a where a.job_id=lease.id)<2 then 'ready' else 'failed' end
 from lost where lease.id=lost.job_id and lease.state='running';
 for sc in select * from public.knowledge_cycles c where synthesis_enabled and public.concept_editor_161(c.user_id,c.brand_id)
 and exists(select from public.user_settings s where s.user_id=c.user_id and nullif(trim(s.gemini_api_key),'') is not null)
 and exists(select from public.concept_jobs x where x.user_id=c.user_id and x.brand_id=c.brand_id and x.state='ready' and x.available_at<=now())
 and not exists(select from public.concept_jobs x where x.user_id=c.user_id and x.brand_id=c.brand_id and x.state='running')
 order by (select min(created_at) from public.concept_jobs x where x.user_id=c.user_id and x.brand_id=c.brand_id and x.state='ready')
 for update skip locked loop
  select count(*),coalesce(sum(a.tokens),0) into calls,total from public.concept_attempts a join public.concept_jobs x on x.id=a.job_id
  where x.user_id=sc.user_id and x.brand_id=sc.brand_id and a.started_at>now()-interval '24 hours';
  if calls>=sc.daily_calls_161 or total+70000>sc.daily_tokens_161 then
    update public.knowledge_cycles set opportunity_state='budget' where user_id=sc.user_id and brand_id=sc.brand_id; continue;
  end if;
  -- Janela limitada. Uma em quatro reservas mantém a ordem de chegada.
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
  select x.* into j from scored r join public.concept_jobs x on x.id=r.id
   where x.user_id=sc.user_id and x.brand_id=sc.brand_id and x.state='ready' and x.available_at<=now()
   order by case when mod((select count(*) from public.concept_attempts a
    join public.concept_jobs z on z.id=a.job_id where z.user_id=sc.user_id and z.brand_id=sc.brand_id),4)=3
    then 0 else r.reused-r.n end,r.created_at,r.id limit 1 for update of x skip locked;
  if not found then continue; end if;
  if exists(select from jsonb_array_elements(j.payload->'sources') e where not exists(
    select from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=sc.user_id and d.brand_id=sc.brand_id and not d.archived
    where k.id=(e->>'id')::uuid and k.user_id=sc.user_id and k.brand_id=sc.brand_id and k.status='active'
      and not exists(select from public.knowledge_reviews vr where vr.discovery_id=k.id and vr.blocked)
      and public.concept_facts_161(k)=e-'revision'))
    then update public.concept_jobs set state='stale' where id=j.id;continue;end if;
  -- A fotografia original continua intacta e a conclusão revalida a versão.
  catalog:=public.concept_catalog_161(j.user_id,j.brand_id);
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
  update public.concept_jobs set state='running' where id=j.id;
  insert into public.concept_attempts(job_id) values(j.id) returning id into aid;
  return jsonb_build_object('run_id',aid,'user_id',j.user_id,'input',j.payload || jsonb_build_object('bases',eligible,'comparison_only',comparison));
 end loop;
 return null;
end $function$;

CREATE OR REPLACE FUNCTION public.finish_concept_161(p_run uuid, p_state text, p_model text, p_input integer, p_output integer, p_proposal jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare a public.concept_attempts;j public.concept_jobs; ids uuid[]; target_id uuid; did uuid; q jsonb:=p_proposal;
 t text:=trim(q->>'title'); s text:=trim(q->>'thesis'); op text; st text:=p_state; previous uuid; catalog jsonb;
 mode text; wins int; losses int; docs int; kinds int; strong int; auto_ok boolean; why text;
begin
 select * into a from public.concept_attempts where id=p_run for update;
 if not found then return null;end if;
 select * into j from public.concept_jobs where id=a.job_id for update;
 if a.finished_at is not null then return j.decision_id;end if;
 if st is null or st not in ('none','failed','rejected','proposed','waiting') then st:='rejected';end if;
 select autonomy into mode from public.knowledge_cycles where user_id=j.user_id and brand_id=j.brand_id and synthesis_enabled;
 if mode is null or not public.concept_editor_161(j.user_id,j.brand_id) then st:='stale';end if;
 if st='proposed' then
   begin
    select array_agg(distinct x::uuid) into ids from jsonb_array_elements_text(q->'ids') x;
    target_id:=(q->>'target')::uuid;
    op:=case when target_id is null then 'create' else 'enrich' end;
    catalog:=public.concept_catalog_161(j.user_id,j.brand_id);
    select count(distinct e->>'document_id'),count(distinct e->>'kind'),count(distinct d.id) filter(where d.title !~* '(linkedin|postagem|instagram|newsletter|cta)')
      into docs,kinds,strong from jsonb_array_elements(j.payload->'sources') e join public.knowledge_documents d on d.id=(e->>'document_id')::uuid
     where (e->>'id')::uuid=any(ids) and not d.archived;
    if t is null or length(t) not between 12 and 120 or s is null or length(s) not between 300 and 1500 or
     coalesce(length(q->>'distinction'),0)<80 or coalesce(cardinality(ids),0) not between 6 and 12 or docs<3 or kinds<3
     or coalesce(jsonb_array_length(q->'subthemes'),0)<3 or coalesce(jsonb_array_length(q->'applications'),0)<3
     or exists(select from jsonb_array_elements(q->'subthemes') angle where coalesce(length(angle->>'title'),0)<8 or coalesce(jsonb_array_length(angle->'ids'),0)<2
       or exists(select from jsonb_array_elements_text(angle->'ids') ref where not(ref::uuid=any(ids))))
     or exists(select from unnest(ids) x where not exists(select from jsonb_array_elements(j.payload->'sources') e where (e->>'id')::uuid=x))
     then st:='rejected'; why:='invalid_proposal';
    elsif target_id is null and exists(select from jsonb_array_elements(catalog) e where lower(e->>'title')=lower(t))
     then st:='rejected'; why:='existing_title';
    elsif target_id is not null and exists(select from public.knowledge_decisions kd where kd.user_id=j.user_id
        and kd.brand_id=j.brand_id and kd.state='pending' and kd.target=target_id)
     then st:='rejected'; why:='pending_target';
    elsif exists(select from public.knowledge_decisions kd where kd.user_id=j.user_id and kd.brand_id=j.brand_id
        and kd.state='pending' and lower(kd.title)=lower(t))
     then st:='rejected'; why:='pending_title';
    elsif target_id is not null then
      select (e->>'version')::uuid into previous from jsonb_array_elements(j.payload->'bases') e
       where (e->>'id')::uuid=target_id and catalog @> jsonb_build_array(e) and e->>'thesis'<>s;
      if previous is null then st:='stale';end if;
    end if;
   exception when invalid_text_representation or invalid_parameter_value then st:='rejected'; why:='invalid_proposal';end;
 end if;
 if st='proposed' then
   select count(*) filter(where state='approved'),count(*) filter(where state in ('adjusted','dismissed','undone')) into wins,losses
    from (select x.state from public.concept_jobs x join public.knowledge_decisions kd on kd.id=x.decision_id
     where x.user_id=j.user_id and x.brand_id=j.brand_id and x.context_key=j.context_key and kd.kind=op
      and kd.decided_at>now()-interval '90 days' and x.state in ('approved','adjusted','dismissed','undone') order by kd.decided_at desc limit 10) recent;
   auto_ok:=mode<>'assisted' and strong>=3 and losses=0 and wins>=case when mode='auto' then 5 else 8 end
    and coalesce(q->>'conflict','true')='false' and s !~* '(@|https?://|[0-9]{6})'
    and not exists(select from public.knowledge_decisions x where x.user_id=j.user_id and x.brand_id=j.brand_id and x.state='automatic' and x.decided_at>now()-interval '24 hours');
   insert into public.knowledge_decisions(user_id,brand_id,signature,kind,title,thesis,ids,target,score,evidence)
    values(j.user_id,j.brand_id,'opportunity:'||j.id,op,t,s,ids,target_id,0,
    jsonb_build_object('origin','concept_161','previous',previous,'comparison',q->>'distinction','reason',
     case when auto_ok then 'Aderência confirmada pelo histórico deste tema.' when losses>0 then 'Houve correções recentes neste tema.'
      when mode='assisted' then 'O modo assistido pede sua revisão.' else 'Confira a tese e as fontes antes de incorporar.' end,
     'approved',wins,'required',case when mode='auto' then 5 else 8 end,'points','[]'::jsonb,'sources','[]'::jsonb,
     'subthemes',q->'subthemes','applications',q->'applications','tags','[]'::jsonb,'originals',strong))
    returning id into did;
   update public.concept_jobs set decision_id=did,state='pending' where id=j.id;
   st:='pending';
   if auto_ok then
    begin perform public.apply_concept_161(did,'automatic');st:='automatic';
    exception when raise_exception then st:='pending';end;
   end if;
 end if;
 if st='rejected' then
   if why is null then
     why:=case when q->>'reason' in ('invalid_input','response_shape','title_length','thesis_length','distinction_length',
       'duplicate_title_or_thesis','source_count','source_ids','source_diversity','subtheme_count','subtheme_shape',
       'subtheme_sources','subtheme_coverage','applications','invalid_target','request_too_large','max_tokens',
       'empty_response','invalid_json','pending_target','pending_title') then q->>'reason' else 'unclassified' end;
   end if;
   q:=jsonb_build_object('reason',why);
 end if;
 update public.concept_attempts set outcome=st,finished_at=now(),model=p_model,result=q,
   tokens=case when p_input>0 and p_output>=0 then p_input+p_output else tokens end where id=a.id;
 update public.concept_jobs set state=case when st='failed' and
   (select count(*) from public.concept_attempts where job_id=j.id)<2 then 'ready' else st end,
   available_at=case when st='failed' then now()+interval '30 minutes' else available_at end where id=j.id;
 update public.knowledge_cycles set opportunity_state=st where user_id=j.user_id and brand_id=j.brand_id;
 return did;
end $function$;

CREATE OR REPLACE FUNCTION public.plan_concepts_161(u uuid, b uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare anchor record; src jsonb; catalog jsonb; nearby jsonb; sig text; ctx text; n int; feedback jsonb; jobs int:=0; ident text; capacity int; quota int;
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
 -- Indexar sempre. Com estoque para dois dias, reduzir novas sínteses a uma por dia.
 -- Não consumir âncoras quando a janela estiver cheia. Nunca aumentar o orçamento.
 select least(c.daily_calls_161,c.daily_tokens_161/70000) into capacity
 from public.knowledge_cycles c where c.user_id=u and c.brand_id=b and c.synthesis_enabled;
 if coalesce(capacity,0)<1 then return case when n>0 then 'indexing' else 'waiting' end; end if;
 select case when count(*)>=2*capacity then 1 else 2*capacity end into quota
 from public.concept_jobs x where x.user_id=u and x.brand_id=b and x.state in ('ready','running');
 select quota-count(*) into quota from public.concept_jobs x where x.user_id=u and x.brand_id=b
   and x.created_at>now()-interval '24 hours';
 if quota<=0 then return case when n>0 then 'indexing' else 'waiting' end; end if;
 catalog:=public.concept_catalog_161(u,b);
 select concat_ws(' ',name,essence) into ident from public.brands where id=b;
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

commit;
