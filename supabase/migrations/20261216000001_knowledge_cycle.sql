-- #147. O cron existente chama a revisão. Sem geração de texto, publicação ou alteração de versões.
begin;
create table if not exists public.knowledge_cycles (
  user_id uuid not null references auth.users(id) on delete cascade,
  brand_id uuid not null references public.brands(id) on delete cascade,
  checked_at timestamptz, topics jsonb not null default '[]', dismissed text[] not null default '{}',
  primary key(user_id,brand_id)
);
create table if not exists public.knowledge_reviews (
  discovery_id uuid primary key references public.knowledge_discoveries(id) on delete cascade,
  user_id uuid not null, brand_id uuid not null, checked_at timestamptz not null,
  linked_to uuid, blocked boolean not null default false
);
create table if not exists public.mother_shares (
  content_id uuid not null references public.contents(id) on delete cascade,
  profile_id uuid not null references public.communication_profiles(id) on delete cascade,
  user_id uuid not null default auth.uid(), brand_id uuid not null,
  primary key(content_id,profile_id)
);
do $$
declare t text;
begin
  foreach t in array array['knowledge_cycles','knowledge_reviews','mother_shares'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select on public.%I to authenticated,service_role',t);
    execute format('drop policy if exists read_own on public.%I',t);
    execute format('create policy read_own on public.%I for select to authenticated using (user_id=auth.uid() and public.is_brand_member(brand_id))',t);
  end loop;
end $$;

-- Uma única fila justa. Uma nova versão validada torna elegíveis novamente os itens sem vínculo.
create or replace function public.refresh_knowledge_cycle() returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare n integer; scope record;
begin
  if not pg_try_advisory_xact_lock(147,147) then return 0; end if;
  insert into public.knowledge_cycles(user_id,brand_id)
    select distinct user_id,brand_id from public.knowledge_discoveries where status='active' and brand_id is not null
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
  ), terms as materialized (
    select distinct a.id,plainto_tsquery('portuguese',tag) term
    from batch a cross join lateral unnest(a.tags) tag
    where length(trim(tag))>=4 and numnode(plainto_tsquery('portuguese',tag))>0
  ), matches as (
    select a.id,b.id mother from batch a join bases b on b.brand_id=a.brand_id and b.user_id=a.user_id
    join terms t on t.id=a.id and b.words @@ t.term
    group by a.id,b.id having count(*)>=3 and bool_or(b.heading @@ t.term)
  ), chosen as (
    select id,(array_agg(mother))[1] mother from matches group by id having count(*)=1
  ), linked as (
    update public.knowledge_discoveries k set content_id=m.mother,updated_at=now()
    from chosen m where k.id=m.id and k.status='active' and k.content_id is null
      and not exists(select 1 from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
    returning k.id,k.content_id
  )
  insert into public.knowledge_reviews(discovery_id,user_id,brand_id,checked_at,linked_to)
    select a.id,a.user_id,a.brand_id,now(),l.content_id from batch a left join linked l on l.id=a.id
    on conflict(discovery_id) do update set checked_at=now(),linked_to=excluded.linked_to;
  get diagnostics n=row_count;

  update public.knowledge_cycles c set checked_at=null where exists(
    select from public.knowledge_reviews r where r.user_id=c.user_id and r.brand_id=c.brand_id
    and r.checked_at=now() and r.linked_to is not null);

  -- Recalcular uma marca por vez. A fila de propostas não reserva material antes da escolha.
  select * into scope from public.knowledge_cycles
    where checked_at is null or checked_at<now()-interval '1 day'
    order by checked_at nulls first,user_id,brand_id limit 1 for update;
  if found then
    with loose as materialized (
      select k.id,k.document_id,k.tags from public.knowledge_discoveries k
      join public.knowledge_documents d on d.id=k.document_id and d.user_id=k.user_id and d.brand_id=k.brand_id and not d.archived
      where k.user_id=scope.user_id and k.brand_id=scope.brand_id and k.status='active' and k.content_id is null
      and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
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
    update public.knowledge_cycles set checked_at=now(),topics=coalesce((select jsonb_agg(to_jsonb(g) order by docs desc,a,b) from top_groups g),'[]')
    where user_id=scope.user_id and brand_id=scope.brand_id;
  end if;
  return n;
end $$;
revoke all on function public.refresh_knowledge_cycle() from public,anon,authenticated;
grant execute on function public.refresh_knowledge_cycle() to service_role;

-- A decisão é atômica: se uma fonte mudou, não criar rascunho parcial.
create or replace function public.curate_knowledge(p_action text,p_brand uuid,p_ids uuid[] default '{}',
  p_content uuid default null,p_profile uuid default null,p_title text default null,p_text text default null,p_signature text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare u uuid:=auth.uid(); target uuid:=p_content; n integer;
begin
  if u is null or public.is_brand_member(p_brand) is not true then raise exception 'Marca indisponível.'; end if;
  if p_action='dismiss' then
    update public.knowledge_cycles set dismissed=array_append(dismissed,p_signature),
      topics=(select coalesce(jsonb_agg(t),'[]') from jsonb_array_elements(topics)t where t->>'signature'<>p_signature)
      where brand_id=p_brand and user_id=u and topics @> jsonb_build_array(jsonb_build_object('signature',p_signature));
    if not found then raise exception 'Atualize as propostas.'; end if;
    return null;
  end if;
  if p_action in ('share','link','undo') then
    perform 1 from public.contents c join public.communication_profiles p on p.id=c.profile_id
      where c.id=p_content and c.user_id=u and c.status<>'discarded' and p.brand_id=p_brand
      and exists(select from public.content_base_versions v where v.content_id=c.id and v.user_id=u and v.status='validated')
      for update of c;
    if not found then raise exception 'Selecione uma base validada desta marca.'; end if;
  end if;
  if p_action='unshare' then
    delete from public.mother_shares where user_id=u and content_id=p_content and profile_id=p_profile and brand_id=p_brand;
    return p_content;
  end if;
  if p_action in ('share','draft') and not exists(select from public.communication_profiles p
    where p.id=p_profile and p.status='active' and p.brand_id=p_brand) then raise exception 'Escolha um perfil ativo desta marca.'; end if;
  if p_action='share' then
    insert into public.mother_shares(content_id,profile_id,user_id,brand_id) values(p_content,p_profile,u,p_brand) on conflict do nothing;
    return p_content;
  end if;
  if p_action is null or p_action not in ('draft','link','undo') or coalesce(cardinality(p_ids),0) not between 1 and 60 then
    raise exception 'Confira a seleção de materiais.';
  end if;
  perform 1 from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id
    and d.user_id=u and d.brand_id=p_brand and not d.archived
    where k.id=any(p_ids) and k.user_id=u and k.brand_id=p_brand and k.status='active'
    and (case when p_action='undo' then k.content_id=p_content and exists(select from public.knowledge_reviews r where r.discovery_id=k.id and r.linked_to=p_content)
         else k.content_id is null end)
    order by k.id for update of k;
  get diagnostics n=row_count;
  if n<>cardinality(p_ids) or exists(select from public.content_piece_plans pl where pl.discovery_ids && p_ids and pl.status in ('planned','produced')) then
    raise exception 'Material alterado ou em uso. Atualize a seleção.';
  end if;
  if p_action='draft' then
    if coalesce(length(trim(p_title)),0) not between 1 and 180 or coalesce(length(trim(p_text)),0) not between 1 and 6000 then raise exception 'Preencha o tema e a tese.'; end if;
    insert into public.contents(user_id,profile_id,title,body,status,validation_format,versions,position,metadata)
      values(u,p_profile,trim(p_title),jsonb_build_object('frase',trim(p_title),'texto',trim(p_text)),
      'pending_validation','knowledge_base','[]',0,jsonb_build_object('purpose','knowledge_base','origin','discovery','discovery_ids',p_ids))
      returning id into target;
  elsif p_action='undo' then
    update public.knowledge_reviews set blocked=true,linked_to=null where discovery_id=any(p_ids);
    target:=null;
  end if;
  update public.knowledge_discoveries set content_id=target,status=case when p_action='draft' then 'drafted' else 'active' end,
    updated_at=now() where id=any(p_ids) and user_id=u;
  update public.knowledge_cycles set checked_at=null where user_id=u and brand_id=p_brand;
  return target;
end $$;
revoke all on function public.curate_knowledge(text,uuid,uuid[],uuid,uuid,text,text,text) from public,anon;
grant execute on function public.curate_knowledge(text,uuid,uuid[],uuid,uuid,text,text,text) to authenticated;
commit;
