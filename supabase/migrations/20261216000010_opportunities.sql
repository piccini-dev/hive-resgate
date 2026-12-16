-- #161. Fila por evidência, contrato de serviço separado de #151.
begin;
alter table public.knowledge_cycles add column if not exists daily_calls_161 int not null default 0 check(daily_calls_161 between 0 and 100);
alter table public.knowledge_cycles add column if not exists daily_tokens_161 int not null default 0 check(daily_tokens_161 between 0 and 5000000);
alter table public.knowledge_cycles add column if not exists opportunity_state text not null default 'waiting';
create table if not exists public.concept_memory(
 user_id uuid not null, brand_id uuid not null, source_id uuid not null, revision int not null, fingerprint text not null,
 facts jsonb not null, recorded_at timestamptz not null default now(), processed_at timestamptz,
 primary key(user_id,brand_id,source_id,revision));
create table if not exists public.concept_jobs(
 id uuid primary key default gen_random_uuid(),user_id uuid not null,brand_id uuid not null,
 signature text not null, context_key text not null, payload jsonb not null, state text not null default 'ready'
 check(state in ('ready','running','none','rejected','waiting','failed','pending','automatic','stale','approved','adjusted','dismissed','undone')),
 created_at timestamptz not null default now(), available_at timestamptz not null default now(),
 decision_id uuid unique references public.knowledge_decisions(id), unique(user_id,brand_id,signature));
create table if not exists public.concept_attempts(
 id uuid primary key default gen_random_uuid(), job_id uuid not null references public.concept_jobs(id),
 started_at timestamptz not null default now(), finished_at timestamptz, outcome text,
 tokens int not null default 70000, model text, result jsonb);
create unique index if not exists concept_active_161 on public.concept_attempts(job_id) where finished_at is null;
create index if not exists concept_attempt_time on public.concept_attempts(started_at);
create table if not exists public.concept_versions(
 version_id uuid primary key references public.content_base_versions(id), content_id uuid not null references public.contents(id),
 user_id uuid not null,brand_id uuid not null, previous_id uuid, decision_id uuid not null references public.knowledge_decisions(id),
 evidence jsonb not null, created_at timestamptz not null default now(), reversal boolean not null default false);
create index if not exists concept_versions_base on public.concept_versions(content_id);
create table if not exists public.concept_evidence(
 user_id uuid not null,brand_id uuid not null,source_id uuid not null,content_id uuid not null,version_id uuid not null references public.concept_versions,
 revision int not null, primary key(version_id,source_id),
 foreign key(user_id,brand_id,source_id,revision) references public.concept_memory(user_id,brand_id,source_id,revision));
do $$ declare t text; begin
 foreach t in array array['concept_memory','concept_jobs','concept_attempts','concept_versions','concept_evidence'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 if t in ('concept_versions','concept_evidence') then
 execute format('grant select on public.%I to authenticated,service_role',t);
 execute format('drop policy if exists owner_161 on public.%I',t);
 execute format('create policy owner_161 on public.%I for select to authenticated using(user_id=auth.uid() and public.is_brand_member(brand_id))',t);
 end if;
 end loop;
end $$;
create or replace function public.concept_editor_161(u uuid,b uuid) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select from public.brands br join public.workspace_members m on m.workspace_id=br.workspace_id
 where br.id=b and m.user_id=u and br.status='active' and m.role in ('owner','editor'))
$$;
create or replace function public.concept_catalog_161(u uuid,b uuid) returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'version',v.id,'thesis',left(concat_ws(' ',v.body->>'frase',v.body->>'texto'),800)) order by c.id),'[]')
 from public.contents c left join public.communication_profiles cp on cp.id=c.profile_id
 join lateral(select id,body from public.content_base_versions where content_id=c.id and user_id=u and status='validated' order by ordinal desc limit 1)v on true
 where c.user_id=u and c.status='validated' and (cp.brand_id=b or exists(select from public.concept_versions cv where cv.content_id=c.id and cv.user_id=u and cv.brand_id=b))
$$;
create or replace function public.concept_facts_161(k public.knowledge_discoveries) returns jsonb language sql immutable set search_path=pg_catalog,public as $$
 select jsonb_build_object('id',k.id,'document_id',k.document_id,'title',k.title,'summary',k.summary,'kind',k.kind,'tags',k.tags,'excerpt',k.excerpt,'chunk',k.chunk_id)
$$;
alter table public.knowledge_discoveries add column if not exists concept_version_id uuid references public.concept_versions(version_id);
-- Agrupamento local por proximidade do trecho e, na ausência de vetor, por conceitos compartilhados.
create or replace function public.plan_concepts_161(u uuid,b uuid) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare anchor record; src jsonb; catalog jsonb; nearby jsonb; sig text; ctx text; n int; feedback jsonb; jobs int:=0; ident text;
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
 catalog:=public.concept_catalog_161(u,b);
 select concat_ws(' ',name,essence) into ident from public.brands where id=b;
 for anchor in
   select m.source_id,m.revision,k.tags,k.title,ch.embedding from public.concept_memory m
    join public.knowledge_discoveries k on k.id=m.source_id and k.user_id=u and k.brand_id=b and k.status='active'
    join public.knowledge_documents d on d.id=k.document_id and not d.archived and d.brand_id=b and d.user_id=u
    left join public.knowledge_chunks ch on ch.id=k.chunk_id and ch.user_id=u and ch.document_id=d.id
   where m.user_id=u and m.brand_id=b and m.processed_at is null and m.revision=(select max(r.revision) from public.concept_memory r where r.user_id=u and r.brand_id=b and r.source_id=m.source_id) and m.facts=public.concept_facts_161(k)
   order by m.recorded_at,m.source_id limit 6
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
   exit when jobs>=2;
 end loop;
 return case when jobs>0 then 'ready' when n>0 then 'indexing' else 'waiting' end;
end $$;
create or replace function public.refresh_knowledge_cycle() returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare sc record; result text;
begin
 if not pg_try_advisory_xact_lock(147,147) then return 0; end if;
 insert into public.knowledge_cycles(user_id,brand_id)
 select distinct user_id,brand_id from public.knowledge_discoveries where status='active' and brand_id is not null on conflict do nothing;
 select * into sc from public.knowledge_cycles c where public.concept_editor_161(c.user_id,c.brand_id)
 order by c.last_review nulls first,c.brand_id limit 1 for update skip locked;
 if not found then return 0; end if;
 result:=public.plan_concepts_161(sc.user_id,sc.brand_id);
 if sc.checked_at is null or sc.checked_at<now()-interval '1 day' then
    with loose as materialized (
      select k.id,k.document_id,k.tags from public.knowledge_discoveries k
      join public.knowledge_documents d on d.id=k.document_id and d.user_id=k.user_id and d.brand_id=k.brand_id and not d.archived
      where k.user_id=sc.user_id and k.brand_id=sc.brand_id and k.status='active' and k.content_id is null and k.concept_version_id is null
      and not exists(select from public.knowledge_reviews vr where vr.discovery_id=k.id and vr.blocked)
      and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
      and not exists(select from public.knowledge_decisions kd where kd.user_id=k.user_id and kd.brand_id=k.brand_id and kd.state='pending' and kd.evidence->>'origin' in ('conceptual_151','semantic_151') and kd.ids @> array[k.id])
    ), pairs as (
      select distinct l.id,l.document_id,lower(trim(a)) a,lower(trim(b)) b from loose l
      cross join lateral unnest(l.tags) a cross join lateral unnest(l.tags) b
      where lower(trim(a))<lower(trim(b)) and least(length(trim(a)),length(trim(b)))>=3
    ), ranked as (
      select *,row_number() over(partition by a,b,document_id order by id) seq from pairs
    ), groups as (
      select a,b,count(distinct document_id) docs,(array_agg(id order by seq,document_id,id))[1:12] ids
      from ranked group by a,b having count(distinct document_id)>=2 and count(*)>=3
    ), proposals as (
      select *,md5(a||'|'||b||'|'||array_to_string(ids,',')) signature from groups
    ), visible as (
      select distinct on(ids) * from proposals where not(signature=any(sc.dismissed))
      order by ids,a,b
    ), top_groups as (
      select * from visible order by docs desc,cardinality(ids) desc,a,b limit 60
    )
    update public.knowledge_cycles set checked_at=now(),assessed_at=now(),topics=coalesce((select jsonb_agg(to_jsonb(g) order by docs desc,a,b) from top_groups g),'[]')
    where user_id=sc.user_id and brand_id=sc.brand_id;
 end if;
 update public.knowledge_cycles set last_review=now(),opportunity_state=case
 when exists(select from public.concept_jobs j where j.user_id=sc.user_id and j.brand_id=sc.brand_id and j.state='ready') then 'ready'
 when result='waiting' and opportunity_state in ('none','rejected','failed','budget','pending','automatic') then opportunity_state else result end
 where user_id=sc.user_id and brand_id=sc.brand_id;
 return case when result='ready' then 1 else 0 end;
end $$;

create or replace function public.claim_concept_161() returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare j public.concept_jobs; sc public.knowledge_cycles; aid uuid; calls int; total int;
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
  select * into j from public.concept_jobs x where x.user_id=sc.user_id and x.brand_id=sc.brand_id and x.state='ready' and available_at<=now()
   order by created_at,id limit 1 for update skip locked;
  if not found then continue; end if;
  if exists(select from jsonb_array_elements(j.payload->'sources') e where not exists(
    select from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=sc.user_id and d.brand_id=sc.brand_id and not d.archived
    where k.id=(e->>'id')::uuid and k.user_id=sc.user_id and k.brand_id=sc.brand_id and k.status='active' and public.concept_facts_161(k)=e-'revision'))
    then update public.concept_jobs set state='stale' where id=j.id;continue;end if;
  update public.concept_jobs set state='running' where id=j.id;
  insert into public.concept_attempts(job_id) values(j.id) returning id into aid;
  return jsonb_build_object('run_id',aid,'user_id',j.user_id,'input',j.payload);
 end loop;
 return null;
end $$;

-- Os recortes são unidades editoriais reserváveis. As fontes ficam no grafo de evidência.
create unique index if not exists concept_angle_161 on public.knowledge_discoveries(content_id,lower(title))
where concept_version_id is not null and status='active';
-- Append-only: adotar uma nova versão nunca atualiza o corpo legado ou um uso congelado.
create or replace function public.apply_concept_161(did uuid,act text,heading text default null,thought text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.knowledge_decisions; j public.concept_jobs; c uuid; v uuid; prev uuid; doc jsonb; ord int; outcome text; snapshot jsonb; t text; s text;
begin
 select * into d from public.knowledge_decisions where id=did for update;
 if not found or act is null or act not in ('approve','dismiss','automatic','undo') or
 (act<>'automatic' and auth.uid() is distinct from d.user_id) or not public.concept_editor_161(d.user_id,d.brand_id)
 then raise exception 'Decisão indisponível.';end if;
 select * into j from public.concept_jobs where decision_id=did for update;
 if not found then raise exception 'Oportunidade ausente.';end if;
 if d.state<>'pending' and not(act='undo' and d.state in ('automatic','approved','adjusted')) then
  if d.state in ('approved','automatic','adjusted') and act='approve' or d.state='undone' and act='undo' then return d.target;end if;
  raise exception 'Decisão já processada.';
 end if;
 c:=d.target;t:=trim(coalesce(heading,d.title));s:=trim(coalesce(thought,d.thesis));
 if act='dismiss' then outcome:='dismissed';
 else
  if c is not null then
    perform 1 from public.contents ct left join public.communication_profiles p on p.id=ct.profile_id
      where ct.id=c and ct.user_id=d.user_id and ct.status='validated'
      and (p.brand_id=d.brand_id or exists(select from public.concept_versions x where x.content_id=c and x.brand_id=d.brand_id and x.user_id=d.user_id)) for update of ct;
    if not found then raise exception 'Base indisponível.';end if;
    select id into prev from public.content_base_versions where content_id=c and status='validated' order by ordinal desc limit 1;
  end if;
  if act='undo' then
    if not exists(select from public.concept_versions x where x.version_id=prev and x.decision_id=did) then raise exception 'Existe uma versão posterior.';end if;
    if exists(select from public.knowledge_discoveries k join public.content_piece_plans pl on pl.discovery_ids @> array[k.id]
       where k.concept_version_id=prev and pl.status='planned') then raise exception 'Recorte reservado. Preserve o plano atual.';end if;
    update public.knowledge_discoveries k set status='dismissed' where k.concept_version_id=prev and k.status='active'
      and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status='produced');
    if d.kind='create' then
      if exists(select from public.content_base_uses where content_id=c) or exists(select from public.content_piece_plans where content_id=c)
       or exists(select from public.mother_shares where content_id=c) or exists(select from public.content_base_versions where content_id=c and id<>prev)
       then raise exception 'Base em uso. Histórico preservado.';end if;
      update public.contents set status='discarded' where id=c;
    else
      select bv.body into doc from public.concept_versions x join public.content_base_versions bv on bv.id=x.previous_id where x.version_id=prev;
      if doc is null then raise exception 'Versão anterior indisponível.';end if;
    end if;
    outcome:='undone';
  else
    if length(t) not between 12 and 120 or length(s) not between 300 and 3000 then raise exception 'Confira o título e o desenvolvimento da tese.';end if;
    if exists(select from jsonb_array_elements(j.payload->'sources') e where (e->>'id')::uuid=any(d.ids) and not exists(
     select from public.knowledge_discoveries k join public.knowledge_documents kd on kd.id=k.document_id and not kd.archived and kd.user_id=d.user_id and kd.brand_id=d.brand_id
     where k.user_id=d.user_id and k.brand_id=d.brand_id and k.id=(e->>'id')::uuid and k.status='active' and public.concept_facts_161(k)=e-'revision'))
     then raise exception 'Fontes alteradas. Solicite nova revisão.';end if;
    if c is null then
      perform pg_advisory_xact_lock(hashtext(d.user_id::text),hashtext(lower(t)));
      if exists(select from jsonb_array_elements(public.concept_catalog_161(d.user_id,d.brand_id)) q where lower(q->>'title')=lower(t)) then raise exception 'Território já existente.';end if;
      insert into public.contents(user_id,title,body,status,validation_format,versions,position,metadata)
       values(d.user_id,t,jsonb_build_object('frase',t,'texto',s),'validated','knowledge_base','[]',0,
        jsonb_build_object('purpose','knowledge_base','origin','concept_161','brand_id',d.brand_id)) returning id into c;
    elsif prev is distinct from (d.evidence->>'previous')::uuid then raise exception 'A tese evoluiu. Revise a nova versão.';end if;
    doc:=jsonb_build_object('frase',t,'texto',s);
    outcome:=case when act='automatic' then 'automatic' when t<>d.title or s<>d.thesis then 'adjusted' else 'approved' end;
  end if;
  if doc is not null then
   select coalesce(max(ordinal),0)+1 into ord from public.content_base_versions where content_id=c;
   insert into public.content_base_versions(content_id,user_id,ordinal,body,status,validated_at,note)
     values(c,d.user_id,ord,doc,'validated',now(),case when act='undo' then 'Restauração de tese' else 'Curadoria da marca' end) returning id into v;
   snapshot:=jsonb_build_object('input',j.payload,'proposal',d.evidence,'title',d.title,'thesis',d.thesis);
   insert into public.concept_versions(version_id,content_id,user_id,brand_id,previous_id,decision_id,evidence,reversal)
     values(v,c,d.user_id,d.brand_id,prev,did,snapshot,act='undo');
   if act<>'undo' then
    insert into public.concept_evidence(user_id,brand_id,source_id,content_id,version_id,revision)
     select d.user_id,d.brand_id,(e->>'id')::uuid,c,v,(e->>'revision')::int from jsonb_array_elements(j.payload->'sources') e where (e->>'id')::uuid=any(d.ids);
    insert into public.knowledge_discoveries(user_id,brand_id,content_id,title,summary,kind,sources,concept_version_id)
     select d.user_id,d.brand_id,c,left(st->>'title',220),left(concat_ws(E'\n',st->>'title',s),6000),'conceito',
      (select jsonb_agg(jsonb_build_object('document_id',e->>'document_id','title',doc.title,'chunk_id',e->>'chunk',
        'chunk_index',ch.chunk_index,'source_id',e->>'id','revision',e->'revision'))
       from jsonb_array_elements(j.payload->'sources') e join public.knowledge_documents doc on doc.id=(e->>'document_id')::uuid
       left join public.knowledge_chunks ch on ch.id=(e->>'chunk')::uuid and ch.document_id=doc.id and ch.user_id=d.user_id
       where st->'ids' ? (e->>'id')),v from jsonb_array_elements(d.evidence->'subthemes') st
       where length(st->>'title')>=8 and not exists(select from public.knowledge_discoveries old
         where old.content_id=c and lower(old.title)=lower(st->>'title') and old.concept_version_id is not null)
       on conflict do nothing;
   end if;
  end if;
 end if;
 update public.knowledge_decisions set state=outcome,target=c,title=t,thesis=s,decided_at=now() where id=did;
 update public.concept_jobs set state=outcome where id=j.id;
 return c;
end $$;
create or replace function public.decide_concept_161(p_id uuid,p_action text,p_title text default null,p_thesis text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or p_action not in ('approve','dismiss','undo') then raise exception 'Operação indisponível.';end if;
 return public.apply_concept_161(p_id,p_action,p_title,p_thesis);
end $$;

create or replace function public.finish_concept_161(p_run uuid,p_state text,p_model text,p_input int,p_output int,p_proposal jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare a public.concept_attempts;j public.concept_jobs; ids uuid[]; target_id uuid; did uuid; q jsonb:=p_proposal;
 t text:=trim(q->>'title'); s text:=trim(q->>'thesis'); op text; st text:=p_state; previous uuid; catalog jsonb;
 mode text; wins int; losses int; docs int; kinds int; strong int; auto_ok boolean;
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
     or (target_id is null and exists(select from jsonb_array_elements(catalog) e where lower(e->>'title')=lower(t)))
     or exists(select from public.knowledge_decisions kd where kd.user_id=j.user_id and kd.brand_id=j.brand_id and kd.state='pending'
        and (lower(kd.title)=lower(t) or (target_id is not null and kd.target=target_id)))
     then st:='rejected';
    elsif target_id is not null then
      select (e->>'version')::uuid into previous from jsonb_array_elements(j.payload->'bases') e
       where (e->>'id')::uuid=target_id and catalog @> jsonb_build_array(e) and e->>'thesis'<>s;
      if previous is null then st:='stale';end if;
    end if;
   exception when invalid_text_representation or invalid_parameter_value then st:='rejected';end;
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
 update public.concept_attempts set outcome=st,finished_at=now(),model=p_model,result=q,
   tokens=case when p_input>0 and p_output>=0 then p_input+p_output else tokens end where id=a.id;
 update public.concept_jobs set state=case when st='failed' and
   (select count(*) from public.concept_attempts where job_id=j.id)<2 then 'ready' else st end,
   available_at=case when st='failed' then now()+interval '30 minutes' else available_at end where id=j.id;
 update public.knowledge_cycles set opportunity_state=st where user_id=j.user_id and brand_id=j.brand_id;
 return did;
end $$;

-- O conteúdo é acessível à marca. Perfis nunca recebem cópia da tese.
create or replace view public.concept_access_161 with(security_invoker=true) as
 select distinct v.user_id,v.content_id,p.id profile_id,v.brand_id
 from public.concept_versions v join public.communication_profiles p on p.brand_id=v.brand_id and p.status='active'
 join public.contents c on c.id=v.content_id and c.user_id=v.user_id and c.status='validated';
grant select on public.concept_access_161 to authenticated,service_role;
do $$ declare f regprocedure;begin
 foreach f in array array['public.concept_editor_161(uuid,uuid)'::regprocedure,'public.concept_catalog_161(uuid,uuid)'::regprocedure,
 'public.concept_facts_161(public.knowledge_discoveries)'::regprocedure,'public.plan_concepts_161(uuid,uuid)'::regprocedure,
 'public.apply_concept_161(uuid,text,text,text)'::regprocedure,'public.decide_concept_161(uuid,text,text,text)'::regprocedure,
 'public.claim_concept_161()'::regprocedure,'public.finish_concept_161(uuid,text,text,integer,integer,jsonb)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
 end loop;
end $$;
grant execute on function public.decide_concept_161(uuid,text,text,text) to authenticated;
grant execute on function public.claim_concept_161(),public.finish_concept_161(uuid,text,text,integer,integer,jsonb) to service_role;
-- Proteger o novo caminho de gravação também nos clientes antigos.
do $$ declare def text;begin
 select pg_get_functiondef('public.decide_knowledge(uuid,text,uuid,uuid,uuid,text,text)'::regprocedure) into def;
 if position('concept_161' in def)=0 then
 execute regexp_replace(def,'begin', $guard$begin
 if exists(select from public.knowledge_decisions where id=p_id and evidence->>'origin'='concept_161') then raise exception 'Use o fluxo de revisão da marca.';end if;$guard$,'i');
 end if;
end $$;
revoke execute on function public.claim_knowledge_synthesis_151() from service_role;
commit;
