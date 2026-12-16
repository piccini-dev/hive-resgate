-- #151 P2/P3 parcial: filtro conservador; nenhuma síntese artificial.
begin;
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
 -- Tags e trechos não constituem síntese conceitual. Sem síntese validada, não criar.
 -- Classificação ambígua não é decisão estratégica: manter no estoque solto.
 if op<>'enrich' or best.hits<4 or pid is null or best.profile_id is distinct from pid then return; end if;
 target_id:=best.id;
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
 -- Em modos de autonomia, somente decisões realmente executáveis entram na fila.
 -- No assistido, preservar a aprovação explícita de enriquecimentos fortes.
 if not coalesce(eligible,false) then return; end if;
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
-- Recomendações antigas ficam no histórico e serão recalculadas pelo agendador.
update public.knowledge_decisions set state='superseded' where state='pending';
update public.knowledge_cycles set checked_at=null;
commit;
