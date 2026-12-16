begin;
-- Vínculos de significado: nunca alteram a tese. Reutilizam a decisão auditável e seu undo.
create or replace function public.apply_semantic_links_151(p_run uuid,p_links jsonb,p_reserved uuid[] default '{}') returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.knowledge_synthesis_runs; mode text; l record; k record; b record; current_bases jsonb; did uuid; applied int:=0;
begin
 perform pg_advisory_xact_lock(147,147);
 select * into r from public.knowledge_synthesis_runs where id=p_run for update;
 if not found or r.state<>'claimed' or jsonb_typeof(p_links) is distinct from 'array' then return 0; end if;
 if jsonb_array_length(p_links)>12 then return 0; end if;
 select c.autonomy into mode from public.knowledge_cycles c join public.brands br on br.id=c.brand_id and br.status='active'
 join public.workspace_members m on m.workspace_id=br.workspace_id and m.user_id=c.user_id and m.role<>'viewer'
 join public.communication_profiles cp on cp.id=r.profile_id and cp.brand_id=c.brand_id and cp.status='active'
 where c.user_id=r.user_id and c.brand_id=r.brand_id and c.synthesis_enabled
 and coalesce(cp.name,'')=r.snapshot->>'profile' and concat_ws(' ',cp.positioning,cp.expression)=r.snapshot->>'identity';
 if mode is null then return 0; end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]') into current_bases from (
 select c.id,c.title,concat_ws(E'\n',v.body->>'frase',v.body->>'texto') thesis
 from public.contents c join public.communication_profiles cp on cp.id=c.profile_id
 join lateral(select x.body from public.content_base_versions x where x.content_id=c.id and x.user_id=r.user_id and x.status='validated' order by x.ordinal desc limit 1)v on true
 where c.user_id=r.user_id and cp.brand_id=r.brand_id and c.status='validated')q;
 if current_bases is distinct from r.snapshot->'bases' then return 0; end if;
 for l in select x->>'id' sid,x->>'target' dest,x->>'reason' reason
 from jsonb_array_elements(p_links)x
 where jsonb_typeof(x)='object' and (select count(*) from jsonb_array_elements(p_links)y where y->>'id'=x->>'id')=1
 loop
   if applied>=3 or coalesce(length(trim(l.reason)),0) not between 50 and 400 then continue; end if;
   if not exists(select from jsonb_array_elements(r.snapshot->'sources') x where x->>'id'=l.sid)
     or not exists(select from jsonb_array_elements(current_bases)x where x->>'id'=l.dest) then continue; end if;
   select kd.* into k from public.knowledge_discoveries kd
   join public.knowledge_documents d on d.id=kd.document_id and d.user_id=r.user_id and d.brand_id=r.brand_id and not d.archived
   where kd.id::text=l.sid and kd.user_id=r.user_id and kd.brand_id=r.brand_id and kd.status='active' and kd.content_id is null
   and not(kd.id=any(coalesce(p_reserved,'{}')))
   and r.snapshot->'sources' @> jsonb_build_array(jsonb_build_object('id',kd.id,'document_id',kd.document_id,'title',kd.title,'summary',kd.summary,'kind',kd.kind))
   and not exists(select from public.knowledge_reviews v where v.discovery_id=kd.id and v.blocked)
   and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[kd.id] and pl.status in ('planned','produced'))
   and not exists(select from public.knowledge_decisions q where q.user_id=r.user_id and q.brand_id=r.brand_id and q.state in ('pending','dismissed','undone') and q.ids @> array[kd.id])
   for update of kd;
   if not found then continue; end if;
   select c.id,c.title,c.profile_id into b from public.contents c join public.communication_profiles cp on cp.id=c.profile_id and cp.brand_id=r.brand_id and cp.status='active'
   where c.id::text=l.dest and c.user_id=r.user_id and c.status='validated' and c.profile_id=r.profile_id;
   if not found then continue; end if;
   -- Um julgamento generativo não é probabilidade: não atribuir nota de confiança.
   if exists(select from public.knowledge_decisions q where q.user_id=r.user_id and q.brand_id=r.brand_id and q.profile_id=b.profile_id and q.kind='enrich' and q.state in ('dismissed','undone','adjusted','incorporated') and q.decided_at>now()-interval '90 days') then continue; end if;
   if mode<>'assisted' and (select count(*) from public.knowledge_decisions q where q.user_id=r.user_id and q.brand_id=r.brand_id and q.profile_id=b.profile_id and q.kind='enrich' and q.state='automatic' and q.decided_at>now()-interval '24 hours')>=3 then continue; end if;
   insert into public.knowledge_decisions(user_id,brand_id,profile_id,signature,kind,title,thesis,ids,target,score,evidence)
   values(r.user_id,r.brand_id,b.profile_id,'semantic:'||r.id||':'||k.id,'enrich',left(k.title,180),left(k.summary,1500),array[k.id],b.id,0,
   jsonb_build_object('origin','semantic_151','run_id',r.id,'reason',l.reason,'comparison',b.title,'points','[]'::jsonb,'sources','[]'::jsonb,'tags','[]'::jsonb,'originals',0,'approved',0,'required',0))
   on conflict(user_id,brand_id,signature) do nothing returning id into did;
   if did is not null then
      if mode<>'assisted' then perform public.apply_knowledge_decision(did,'automatic'); end if;
      applied:=applied+1;
   end if;
 end loop;
 return applied;
end $$;
revoke all on function public.apply_semantic_links_151(uuid,jsonb,uuid[]) from public,anon,authenticated,service_role;

drop function if exists public.finish_knowledge_synthesis_151(uuid,text,text,integer,integer,jsonb);
create or replace function public.finish_knowledge_synthesis_151(p_run uuid,p_state text,p_model text,p_input integer,p_output integer,p_proposal jsonb default null,p_links jsonb default '[]') returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.knowledge_synthesis_runs; ids uuid[]; n int; docs int; kinds int; did uuid; t text; s text; current_bases jsonb; outcome text:=p_state;
begin
 perform pg_advisory_xact_lock(147,147);
 select * into r from public.knowledge_synthesis_runs where id=p_run for update;
 if not found or r.state<>'claimed' then return null; end if;
 if p_state not in ('empty','failed','proposed') or p_state is null then raise exception 'Estado inválido'; end if;
 if p_state='proposed' then
   if jsonb_typeof(p_proposal) is distinct from 'object' or jsonb_typeof(p_proposal->'ids') is distinct from 'array' or jsonb_typeof(p_proposal->'subthemes') is distinct from 'array' or jsonb_typeof(p_proposal->'applications') is distinct from 'array' then
     update public.knowledge_synthesis_runs set state='stale',finished_at=now(),model=p_model,input_tokens=p_input,output_tokens=p_output where id=r.id;
     return null;
   end if;
   t:=trim(p_proposal->>'title'); s:=trim(p_proposal->>'thesis');
   if jsonb_typeof(p_proposal->'ids')='array' then
     select array_agg(x::uuid order by x::uuid) into ids from jsonb_array_elements_text(p_proposal->'ids') x;
   end if;
   if coalesce(cardinality(ids),0) not between 6 and 12 or coalesce(length(t),0) not between 12 and 120 or coalesce(length(s),0) not between 300 and 1500
     or coalesce(length(p_proposal->>'distinction'),0) not between 80 and 600
     or coalesce(jsonb_array_length(p_proposal->'subthemes'),0) not between 3 and 5
     or coalesce(jsonb_array_length(p_proposal->'applications'),0) not between 3 and 6 then outcome:='stale';
   else
     select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]') into current_bases from (
       select c.id,c.title,concat_ws(E'\n',v.body->>'frase',v.body->>'texto') thesis
       from public.contents c join public.communication_profiles cp on cp.id=c.profile_id
       join lateral(select x.body from public.content_base_versions x where x.content_id=c.id and x.user_id=r.user_id and x.status='validated' order by x.ordinal desc limit 1)v on true
       where c.user_id=r.user_id and cp.brand_id=r.brand_id and c.status='validated'
     )q;
     select count(*),count(distinct k.document_id),count(distinct k.kind) into n,docs,kinds
     from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=r.user_id and d.brand_id=r.brand_id and not d.archived
     where k.id=any(ids) and k.user_id=r.user_id and k.brand_id=r.brand_id and k.status='active' and k.content_id is null
       and r.snapshot->'sources' @> jsonb_build_array(jsonb_build_object('id',k.id,'document_id',k.document_id,'title',k.title,'summary',k.summary,'kind',k.kind))
       and not exists(select from public.knowledge_reviews v where v.discovery_id=k.id and v.blocked)
       and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
       and not exists(select from public.knowledge_decisions kd where kd.user_id=r.user_id and kd.brand_id=r.brand_id and kd.state in ('pending','dismissed','undone') and kd.ids @> array[k.id]);
     if n<>cardinality(ids) or docs<3 or kinds<3 or current_bases is distinct from r.snapshot->'bases'
       or not exists(select from public.knowledge_cycles c join public.brands br on br.id=c.brand_id and br.status='active' join public.workspace_members m on m.workspace_id=br.workspace_id and m.user_id=c.user_id and m.role<>'viewer'
         join public.communication_profiles cp on cp.id=r.profile_id and cp.brand_id=c.brand_id and cp.status='active'
         where c.user_id=r.user_id and c.brand_id=r.brand_id and c.synthesis_enabled and coalesce(cp.name,'')=r.snapshot->>'profile' and concat_ws(' ',cp.positioning,cp.expression)=r.snapshot->>'identity')
       or exists(select from public.contents c join public.communication_profiles cp on cp.id=c.profile_id where c.user_id=r.user_id and cp.brand_id=r.brand_id and c.status<>'discarded' and lower(trim(c.title))=lower(t))
       or exists(select from public.knowledge_decisions kd where kd.user_id=r.user_id and kd.brand_id=r.brand_id and ((kd.kind='create' and kd.state='pending') or (lower(trim(kd.title))=lower(t) and kd.state in ('dismissed','undone'))))
       then outcome:='stale';
     else
       insert into public.knowledge_decisions(user_id,brand_id,profile_id,signature,kind,title,thesis,ids,score,evidence)
       values(r.user_id,r.brand_id,r.profile_id,'conceptual:'||r.id,'create',t,s,ids,0,
        jsonb_build_object('origin','conceptual_151','run_id',r.id,'reason','Novo território sugerido para sua decisão conceitual.','comparison',p_proposal->>'distinction','subthemes',p_proposal->'subthemes','applications',p_proposal->'applications','sources','[]'::jsonb,'points','[]'::jsonb,'tags','[]'::jsonb,'originals',docs,'approved',0,'required',0))
       returning id into did;
     end if;
   end if;
 end if;
 if p_state in ('empty','proposed') and outcome<>'stale' then perform public.apply_semantic_links_151(r.id,p_links,coalesce(ids,'{}')); end if;
 update public.knowledge_synthesis_runs set state=outcome,finished_at=now(),model=p_model,input_tokens=p_input,output_tokens=p_output,decision_id=did where id=r.id;
 return did;
end $$;
revoke all on function public.finish_knowledge_synthesis_151(uuid,text,text,integer,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.finish_knowledge_synthesis_151(uuid,text,text,integer,integer,jsonb,jsonb) to service_role;
create or replace function public.refresh_knowledge_cycle() returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare n integer; scope record; proposal jsonb;
begin
  if not pg_try_advisory_xact_lock(147,147) then return 0; end if;
  insert into public.knowledge_cycles(user_id,brand_id)
    select distinct k.user_id,k.brand_id from public.knowledge_discoveries k where k.status='active' and k.brand_id is not null
    on conflict do nothing;
  with bases as materialized (
    select distinct on(c.id) c.id,c.user_id,p.brand_id,coalesce(v.validated_at,v.created_at) validated,
      to_tsvector('portuguese',c.title) heading,
      to_tsvector('portuguese',concat_ws(' ',c.title,v.body->>'frase',v.body->>'texto')) words
    from public.contents c join public.content_base_versions v on v.content_id=c.id and v.user_id=c.user_id
    join public.communication_profiles p on p.id=c.profile_id and p.status='active'
    where c.status<>'discarded' and v.status='validated' order by c.id,v.ordinal desc
  ), batch as materialized (
    select k.id,k.user_id,k.brand_id,k.tags
    from public.knowledge_discoveries k
    join public.knowledge_documents d on d.id=k.document_id and not d.archived and d.brand_id=k.brand_id and d.user_id=k.user_id
    left join public.knowledge_reviews r on r.discovery_id=k.id
    where k.content_id is null and k.status='active' and not coalesce(r.blocked,false)
      and (r.checked_at is null or r.checked_at<k.updated_at or r.checked_at<now()-interval '7 days'
        or exists(select 1 from bases b where b.user_id=k.user_id and b.brand_id=k.brand_id and b.validated>r.checked_at))
    order by r.checked_at nulls first,k.id limit 180 for update of k skip locked
  )
  insert into public.knowledge_reviews(discovery_id,user_id,brand_id,checked_at,linked_to)
    select a.id,a.user_id,a.brand_id,now(),null from batch a
    on conflict(discovery_id) do update set checked_at=now(),linked_to=null;
  get diagnostics n=row_count;
  update public.knowledge_cycles c set last_review=now() where exists(
    select from public.knowledge_reviews r where r.user_id=c.user_id and r.brand_id=c.brand_id and r.checked_at=now());

  -- Recalcular uma marca por vez. A fila de propostas não reserva material antes da escolha.
  select * into scope from public.knowledge_cycles c
    where (assessed_at is null or checked_at is null or checked_at<now()-interval '1 day')
    and exists(select from public.brands br join public.workspace_members m on m.workspace_id=br.workspace_id
      where br.id=c.brand_id and m.user_id=c.user_id and br.status='active' and m.role<>'viewer')
    order by checked_at nulls first,user_id,brand_id limit 1 for update;
  if found then
    update public.knowledge_decisions set state='superseded' where user_id=scope.user_id and brand_id=scope.brand_id and state='pending' and coalesce(evidence->>'origin','') not in ('conceptual_151','semantic_151');
    with loose as materialized (
      select k.id,k.document_id,k.tags from public.knowledge_discoveries k
      join public.knowledge_documents d on d.id=k.document_id and d.user_id=k.user_id and d.brand_id=k.brand_id and not d.archived
      where k.user_id=scope.user_id and k.brand_id=scope.brand_id and k.status='active' and k.content_id is null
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
      select distinct on(ids) * from proposals where not(signature=any(scope.dismissed))
      order by ids,a,b
    ), top_groups as (
      select * from visible order by docs desc,cardinality(ids) desc,a,b limit 60
    )
    update public.knowledge_cycles set checked_at=now(),assessed_at=now(),topics=coalesce((select jsonb_agg(to_jsonb(g) order by docs desc,a,b) from top_groups g),'[]')
    where user_id=scope.user_id and brand_id=scope.brand_id;
    for proposal in select jsonb_array_elements(topics) from public.knowledge_cycles
      where user_id=scope.user_id and brand_id=scope.brand_id loop
      perform public.assess_knowledge(scope.user_id,scope.brand_id,proposal);
    end loop;
  end if;
  return n;
end $$;
revoke all on function public.refresh_knowledge_cycle() from public,anon,authenticated;
grant execute on function public.refresh_knowledge_cycle() to service_role;
commit;
