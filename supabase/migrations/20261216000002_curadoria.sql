-- #149. Sem IA adicional. A revisão agenda decisões explicáveis por marca.
begin;
alter table public.knowledge_cycles add column if not exists autonomy text not null default 'balanced' check(autonomy in ('assisted','balanced','auto'));
alter table public.knowledge_cycles add column if not exists assessed_at timestamptz;
alter table public.knowledge_cycles add column if not exists last_review timestamptz;
create table if not exists public.knowledge_decisions(
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
 brand_id uuid not null references public.brands on delete cascade, profile_id uuid,
 signature text not null, kind text not null check(kind in ('create','enrich','review')),
 title text not null, thesis text not null, ids uuid[] not null, target uuid,
 score int not null check(score between 0 and 100), evidence jsonb not null,
 state text not null default 'pending', created_at timestamptz not null default now(), decided_at timestamptz,
 unique(user_id,brand_id,signature)
);
alter table public.knowledge_decisions enable row level security;
revoke all on public.knowledge_decisions from public,anon,authenticated;
grant select on public.knowledge_decisions to authenticated,service_role;
drop policy if exists decisions_own on public.knowledge_decisions;
create policy decisions_own on public.knowledge_decisions for select to authenticated using(user_id=auth.uid() and public.is_brand_member(brand_id));
create index if not exists knowledge_decision_activity on public.knowledge_decisions(user_id,brand_id,state,decided_at desc);

-- Escrita única para aprovação, ajustes e execução pelo agendador.
create or replace function public.apply_knowledge_decision(did uuid, act text, dest uuid default null, prof uuid default null,
 heading text default null, thought text default null) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.knowledge_decisions; u uuid:=auth.uid(); c uuid; p uuid; n int; t text; s text; outcome text; undoing boolean:=act='undo';
begin
 select * into r from public.knowledge_decisions where id=did for update;
 if act='automatic' then u:=r.user_id; end if;
 if r.id is null or r.user_id is distinct from u or u is null or (act<>'automatic' and public.is_brand_member(r.brand_id) is not true) then raise exception 'Decisão indisponível.'; end if;
 if act is null or act not in ('approve','dismiss','undo','automatic') or
    (undoing and r.state<>'automatic') or (not undoing and r.state<>'pending') then raise exception 'Decisão já processada.'; end if;
 if act='approve' and r.kind='review' and dest is null then raise exception 'Escolha uma base para incorporar as referências.'; end if;
 if act='dismiss' then
   update public.knowledge_decisions set state='dismissed',decided_at=now() where id=did;
   return null;
 end if;
 c:=coalesce(dest,r.target); p:=coalesce(prof,r.profile_id);
 t:=trim(coalesce(heading,r.title)); s:=trim(coalesce(thought,r.thesis));
 if undoing then c:=r.target; p:=r.profile_id; end if;
 if c is not null then
   select cp.id into p from public.contents ct join public.communication_profiles cp on cp.id=ct.profile_id
    where ct.user_id=u and ct.id=c and cp.brand_id=r.brand_id and cp.status='active' and ct.status='validated'
      and exists(select from public.content_base_versions v where v.content_id=c and v.status='validated' and v.user_id=u)
    for update of ct;
   if not found then raise exception 'Confira o conteúdo de destino.'; end if;
 elsif not exists(select from public.communication_profiles where id=p and brand_id=r.brand_id and status='active') then
   raise exception 'Escolha um perfil ativo.';
 end if;
 perform 1 from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id and d.user_id=u and d.brand_id=r.brand_id
 where k.id=any(r.ids) and k.user_id=u and k.brand_id=r.brand_id and k.status='active' and (undoing or not d.archived)
 and case when undoing then k.content_id=c else k.content_id is null end order by k.id for update of k;
 get diagnostics n=row_count;
 if n=0 or n<>cardinality(r.ids) or exists(select from public.content_piece_plans pl where pl.discovery_ids && r.ids and pl.status in ('planned','produced')) then
   raise exception 'Há material em uso ou alterado. Nenhum vínculo foi modificado.';
 end if;
 if undoing then
   if r.kind='create' then
     if exists(select from public.content_base_uses where content_id=c) or exists(select from public.content_piece_plans where content_id=c)
       or exists(select from public.mother_shares where content_id=c)
       or exists(select from public.knowledge_discoveries where content_id=c and not(id=any(r.ids)))
       or (select count(*) from public.content_base_versions where content_id=c)<>1
       or not exists(select from public.contents where id=c and metadata->>'decision'=did::text and title=r.title and body->>'texto'=r.thesis)
       then raise exception 'Esta base já foi usada, compartilhada ou editada. Histórico preservado.'; end if;
     update public.contents set status='discarded' where id=c and user_id=u;
   end if;
   update public.knowledge_discoveries set content_id=null where id=any(r.ids) and user_id=u;
   update public.knowledge_reviews set blocked=true,linked_to=null where discovery_id=any(r.ids);
   update public.knowledge_decisions set state='undone',decided_at=now() where id=did;
   return c;
 end if;
 if c is null then
   if length(t) not between 4 and 180 or length(s) not between 10 and 6000 then raise exception 'Confira título e tese.'; end if;
   perform pg_advisory_xact_lock(hashtext(u::text),hashtext(lower(t)));
   if exists(select from public.contents ct join public.communication_profiles cp on cp.id=ct.profile_id
      where ct.user_id=u and cp.brand_id=r.brand_id and ct.status<>'discarded' and lower(trim(ct.title))=lower(t))
      then raise exception 'Já existe um conteúdo com este título.'; end if;
   insert into public.contents(user_id,profile_id,title,body,status,validation_format,versions,position,metadata)
    values(u,p,t,jsonb_build_object('frase',split_part(s,E'\n',1),'texto',s),'validated','knowledge_base','[]',0,
       jsonb_build_object('purpose','knowledge_base','origin','curation','decision',did,'discovery_ids',r.ids)) returning id into c;
   insert into public.content_base_versions(content_id,user_id,ordinal,body,status,validated_at)
    select id,u,1,body,'validated',now() from public.contents where id=c;
 end if;
 update public.knowledge_discoveries set content_id=c where id=any(r.ids) and user_id=u;
 outcome:=case when act='automatic' then 'automatic' when dest is not null and dest is distinct from r.target then 'incorporated'
   when t<>r.title or s<>r.thesis or p is distinct from r.profile_id then 'adjusted' else 'approved' end;
 update public.knowledge_decisions set state=outcome,decided_at=now(),target=c,profile_id=p,
   evidence=evidence||jsonb_build_object('original_title',title,'original_thesis',thesis,'original_profile',profile_id),
   title=t,thesis=s where id=did;
 update public.knowledge_decisions set state='superseded' where user_id=u and brand_id=r.brand_id and state='pending' and ids && r.ids;
 return c;
end $$;
revoke all on function public.apply_knowledge_decision(uuid,text,uuid,uuid,text,text) from public,anon,authenticated,service_role;

create or replace function public.decide_knowledge(p_brand uuid,p_action text,p_id uuid default null,p_target uuid default null,
 p_profile uuid default null,p_title text default null,p_thesis text default null) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or public.is_brand_member(p_brand) is not true or not exists(
    select from public.brands br join public.workspace_members m on m.workspace_id=br.workspace_id
    where br.id=p_brand and br.status='active' and m.user_id=auth.uid() and m.role<>'viewer') then raise exception 'Marca indisponível.'; end if;
 if p_action in ('assisted','balanced','auto') then
   insert into public.knowledge_cycles(user_id,brand_id,autonomy) values(auth.uid(),p_brand,p_action)
   on conflict(user_id,brand_id) do update set autonomy=excluded.autonomy,checked_at=null;
   return null;
 end if;
 if p_action is null or p_action not in ('approve','dismiss','undo') or not exists(select from public.knowledge_decisions
     where id=p_id and brand_id=p_brand and user_id=auth.uid()) then raise exception 'Decisão indisponível.'; end if;
 return public.apply_knowledge_decision(p_id,p_action,p_target,p_profile,p_title,p_thesis);
end $$;
revoke all on function public.decide_knowledge(uuid,text,uuid,uuid,uuid,text,text) from public,anon;
grant execute on function public.decide_knowledge(uuid,text,uuid,uuid,uuid,text,text) to authenticated;

-- Propostas extrativas. A indicação de aderência mede sinais observáveis, não probabilidade.
create or replace function public.assess_knowledge(u uuid,b uuid,topic jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 a text:=topic->>'a'; z text:=topic->>'b'; sig text:=topic->>'signature'; mode text;
 qa tsquery; qz tsquery; raw uuid[]; sample record; best record; fit record;
 op text; pid uuid; target_id uuid; points int[]; rating int; yes_count int; recent int; neg int;
 eligible boolean; new_id uuid; reason text; label text; main text; material uuid[];
begin
 select autonomy into mode from public.knowledge_cycles where user_id=u and brand_id=b;
 if mode is null or exists(select from public.knowledge_decisions where user_id=u and brand_id=b and signature=sig and state not in ('pending','superseded')) then return; end if;
 qa:=plainto_tsquery('portuguese',a); qz:=plainto_tsquery('portuguese',z);
 if numnode(qa)=0 or numnode(qz)=0 or qa::text=qz::text then return; end if;
 select array_agg(x::uuid) into raw from jsonb_array_elements_text(topic->'ids') x;
 with pool as (
   select k.id,k.title,k.summary,k.kind,d.title doc,d.id source,
    case when d.title ~* '(linkedin|instagram|postagem|newsletter|cta|rede social|carrossel|posts?)' then 0
     when d.title ~* '(livro|aula|cap[ií]tulo|transcri|m[oó]dulo|entrevista|podcast|case|m[eé]todo|oficina)' then 2 else 1 end quality,
    regexp_replace(lower(coalesce(nullif(k.excerpt,''),k.summary)),'[^[:alnum:]]','','g') fingerprint
   from public.knowledge_discoveries k join public.knowledge_documents d on d.id=k.document_id
   where k.user_id=u and d.user_id=u and k.brand_id=b and d.brand_id=b and not d.archived and k.id=any(raw)
    and k.content_id is null and k.status='active' and length(trim(k.summary))>=20
    and not exists(select from public.knowledge_reviews v where v.discovery_id=k.id and v.blocked)
    and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
 ), unique_items as (
   select distinct on(fingerprint) * from pool where length(fingerprint)>15 order by fingerprint,quality desc,id
 ), ranked as (
   select *,row_number() over(partition by source order by (kind='conceito') desc nulls last,id) seq from unique_items
 )
 select array_agg(id order by id) ids,count(distinct source) docs,count(distinct source) filter(where quality=2) originals,
   count(*) filter(where quality=0) recycled,count(distinct kind) kinds,count(*) total,
   array_agg(distinct doc) sources,
   (array_agg(title order by quality desc,(kind='conceito') desc nulls last,length(summary) desc,id))[1] heading,
   (array_agg(summary order by quality desc,(kind='conceito') desc nulls last,length(summary) desc,id))[1] thesis,
   array_agg(summary order by quality desc,seq,id) ideas,
   bool_or(summary ~* '(contradição|contradiz|incompatível|@|https?://|[0-9]{6})') caution
 into sample from ranked;
 if sample.total<3 or sample.docs<2 or sample.recycled*2>=sample.total then return; end if;
 material:=sample.ids; label:=left(sample.heading,180); main:=left(sample.thesis,1500);
 if exists(select from public.knowledge_decisions kd where kd.user_id=u and kd.brand_id=b and kd.signature<>sig
     and (kd.state='pending' or kd.state in ('dismissed','undone') and kd.decided_at>now()-interval '30 days')
     and (kd.ids && material or lower(kd.title)=lower(label) or lower(kd.thesis)=lower(main))) then return; end if;
 -- Compara também rascunhos e propostas existentes. Só bases validadas podem receber vínculos.
 with bases as (
   select c.id,c.title,c.profile_id,c.status,
    to_tsvector('portuguese',c.title) head,
    to_tsvector('portuguese',concat_ws(' ',c.title,c.body->>'frase',c.body->>'texto')) words
   from public.contents c join public.communication_profiles cp on cp.id=c.profile_id
   where c.user_id=u and cp.brand_id=b and c.status<>'discarded' and (c.validation_format='knowledge_base'
    or exists(select from public.content_base_versions v where v.content_id=c.id and v.status='validated'))
 ), ranked as (
   select *,case when lower(title)=lower(label) then 6 else
    (head@@qa)::int+(head@@qz)::int+(words@@qa)::int+(words@@qz)::int end hits from bases
 )
 select *,count(*) over(partition by hits) ties from ranked order by hits desc,id limit 1 into best;
 if best.hits=6 and best.status<>'validated' then return; end if;
 if exists(select from public.contents c join public.communication_profiles cp on cp.id=c.profile_id
    where cp.brand_id=b and c.user_id=u and c.status<>'discarded' and lower(trim(c.body->>'frase'))=lower(trim(main))) then return; end if;
 with candidates as (
   select cp.id, to_tsvector('portuguese',concat_ws(' ',cp.name,cp.positioning,cp.expression)) identity_words,
    to_tsvector('portuguese',concat_ws(' ',au.name,au.definition,array_to_string(au.needs,' '),array_to_string(au.situations,' '))) audience_words
   from public.communication_profiles cp left join public.audiences au on au.id=cp.primary_audience_id and au.brand_id=b
   where cp.brand_id=b and cp.status='active'
 ), scored as (
   select id,(identity_words@@qa)::int+(identity_words@@qz)::int ident,
    (audience_words@@qa)::int+(audience_words@@qz)::int audience from candidates
 )
 select *,count(*) over(partition by ident+audience) ties from scored order by ident+audience desc,id limit 1 into fit;
 if fit.id is null then return; end if;
 pid:=case when fit.ties=1 and fit.ident+fit.audience>0 then fit.id end;
 op:=case when coalesce(best.hits,0)<2 then 'create'
   when best.hits>=3 and best.ties=1 and best.status='validated' and exists(select from public.content_base_versions v where v.content_id=best.id and v.status='validated')
     then 'enrich' else 'review' end;
 if op='enrich' then target_id:=best.id; end if;
 select count(*) filter(where state='approved'),count(*),count(*) filter(where state in ('dismissed','undone','adjusted','incorporated'))
 into yes_count,recent,neg from (select state from public.knowledge_decisions kd where kd.user_id=u and kd.brand_id=b and kd.profile_id=pid
   and kind=op and state in ('approved','dismissed','undone','adjusted','incorporated') and score>=90 and decided_at>now()-interval '90 days' order by decided_at desc limit 10) past;
 points:=array[
   case fit.ident when 2 then 25 when 1 then 16 else 0 end,
   case when sample.originals>=2 then 20 when sample.originals=1 then 14 else 8 end,
   case when op='create' and coalesce(best.hits,0)=0 then 20 when op='enrich' and best.hits>=4 then 20 when op='review' then 10 else 15 end,
   least(15,sample.kinds::int*5),fit.audience*5,least(10,sample.docs::int*3+1)];
 select sum(x) into rating from unnest(points) x;
 if rating<70 then return; end if;
 eligible:=rating>=90 and pid is not null and sample.originals>=2 and sample.recycled=0 and not sample.caution
   and fit.audience>0 and fit.ident=2 and op<>'review' and
   ((op='create' and coalesce(best.hits,0)=0 and sample.kinds>=3 and length(main)>=100 and length(label)>=12
    and label !~* '(episódio|estudo de caso|[0-9]{4}|@|https?://)')
   or (op='enrich' and best.hits>=4 and best.profile_id=pid)) and neg=0 and not exists(select from public.knowledge_decisions kx where kx.user_id=u and kx.brand_id=b and kx.profile_id=pid and kx.state='automatic' and kx.kind=op and kx.decided_at>now()-interval '24 hours' group by kx.kind having count(*)>=case when op='create' then 1 else 3 end)
   and (op='enrich' or yes_count>=case when mode='auto' then 5 else 8 end);
 reason:=case when op='review' then 'Há uma possível sobreposição. Confira a base antes de incorporar.'
   when pid is null or (op='enrich' and best.profile_id<>pid) then 'Confirme o perfil e o destino.'
   when sample.caution then 'Confira se as fontes se contradizem ou contêm dados sensíveis.'
   when sample.originals<2 or sample.recycled>0 then 'Confira a origem e a independência das fontes.'
   when mode='assisted' then 'Seu modo de autonomia pede aprovação.'
   when rating<90 then 'Confira se a ideia representa seu pensamento.'
   when neg>0 then 'Decisões recentes pedem uma nova conferência.'
   when op='create' and not eligible then 'Criação em calibração. Confira a tese e a variedade de aplicações.'
   when not eligible then 'Confirme se o material amplia esta base.'
   else 'Critérios de execução automática atendidos.' end;
 insert into public.knowledge_decisions(user_id,brand_id,profile_id,signature,kind,title,thesis,ids,target,score,evidence)
 values(u,b,pid,sig,op,label,main,material,target_id,rating,jsonb_build_object('points',points,'sources',sample.sources,
 'originals',sample.originals,'comparison',case when best.hits>=2 then best.title end,'reason',reason,'approved',yes_count,
 'required',case when mode='auto' then 5 else 8 end,'tags',array[a,z],'mode',mode))
 on conflict(user_id,brand_id,signature) do update set state='pending',profile_id=excluded.profile_id,kind=excluded.kind,title=excluded.title,
 thesis=excluded.thesis,ids=excluded.ids,target=excluded.target,score=excluded.score,evidence=excluded.evidence
 where knowledge_decisions.state in ('pending','superseded') returning id into new_id;
 if eligible and mode<>'assisted' and new_id is not null then
   perform public.apply_knowledge_decision(new_id,'automatic');
 end if;
end $$;
revoke all on function public.assess_knowledge(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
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
    update public.knowledge_decisions set state='superseded' where user_id=scope.user_id and brand_id=scope.brand_id and state='pending';
    with loose as materialized (
      select k.id,k.document_id,k.tags from public.knowledge_discoveries k
      join public.knowledge_documents d on d.id=k.document_id and d.user_id=k.user_id and d.brand_id=k.brand_id and not d.archived
      where k.user_id=scope.user_id and k.brand_id=scope.brand_id and k.status='active' and k.content_id is null
      and not exists(select from public.knowledge_reviews vr where vr.discovery_id=k.id and vr.blocked)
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
