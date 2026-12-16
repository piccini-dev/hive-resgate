-- Suspensão sem perda das revisões gravadas. Restaurar o worker e frontend anteriores.
begin;
revoke execute on function public.claim_concept_161(),public.finish_concept_161(uuid,text,text,integer,integer,jsonb) from service_role;
revoke execute on function public.decide_concept_161(uuid,text,text,text) from authenticated;
grant execute on function public.claim_knowledge_synthesis_151() to service_role;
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
