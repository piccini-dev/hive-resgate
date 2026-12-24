-- Biblioteca Viva B • simulação isolada. Executar somente em sessão interna autorizada.
-- Nenhum vínculo, reserva, uso ou publicação. As variáveis da sessão NÃO são autorização.
-- A seleção devolve trechos privados. Nunca copiar o resultado para o repositório.
with params as (
 select nullif(current_setting('hive.owner',true),'')::uuid as owner_id,
        nullif(current_setting('hive.profile',true),'')::uuid as profile_id,
        nullif(current_setting('hive.campaign',true),'')::uuid as campaign_id,
        nullif(current_setting('hive.editorial',true),'') as editorial,
        nullif(current_setting('hive.work',true),'') as work
), scope as materialized (
 select p.*,cp.brand_id,cp.front_id,cp.narration_policy,cp.positioning,
        left(concat_ws(' ',c.intent,c.strategy->'matrix'->0->>'focus'),600) goal
 from params p join public.communication_profiles cp on cp.id=p.profile_id and cp.status='active'
 join public.brands b on b.id=cp.brand_id and b.status='active'
 join public.workspace_members wm on wm.user_id=p.owner_id and wm.workspace_id=b.workspace_id and wm.role in ('owner','editor')
 left join public.campaigns c on c.id=p.campaign_id and c.user_id=p.owner_id and c.profile_id=p.profile_id
 where p.campaign_id is null or c.id is not null
), editorials as materialized (
 select e.id,e.slug,e.name,e.curation_status,s.work,
   to_tsvector('portuguese',concat_ws(' ',e.name,e.description,e.objetivo,e.territorio,e.fazer::text,e.temas::text)) terms,
   to_tsvector('portuguese',concat_ws(' ',s.positioning,s.goal)) audience
 from scope s join public.bee_editorials e on e.brand_id=s.brand_id and e.is_active
 and (e.front_id is null or s.front_id=e.front_id)
 where (s.editorial is null or e.slug=s.editorial)
 and (s.narration_policy->'editorial_refs' is null or s.narration_policy->'editorial_refs' ? e.id::text)
 and e.curation_status in ('approved','testing')
), bases as materialized (
 select distinct c.id,c.title,v.id version_id,v.body
 from scope s join public.concept_access_161 a on a.user_id=s.owner_id and a.profile_id=s.profile_id and a.brand_id=s.brand_id
 join public.contents c on c.id=a.content_id and c.user_id=s.owner_id and c.status='validated'
 join lateral (select b.id,b.body from public.content_base_versions b where b.content_id=c.id and b.user_id=s.owner_id
    and b.status='validated' order by b.ordinal desc,b.id limit 1) v on true
), raw as materialized (
 select k.id,k.title,k.summary,k.kind,k.content_id,k.excerpt,k.document_id,k.chunk_id,ch.chunk_index,
  d.title document_title,d.metadata->>'book' book,d.metadata->>'part' part,
  d.metadata->>'category' category,d.metadata->'tags' tags,
  lower(normalize(d.title,NFC)) doc,
  lower(normalize(concat_ws(' ',k.title,k.summary,k.excerpt),NFC)) txt,
  md5(regexp_replace(lower(normalize(k.excerpt,NFC)),'[^[:alnum:]]','','g')) fingerprint
 from scope s
 join public.knowledge_discoveries k on k.user_id=s.owner_id and k.brand_id=s.brand_id and k.status='active'
 join public.knowledge_documents d on d.id=k.document_id and d.user_id=s.owner_id and d.brand_id=s.brand_id and not d.archived
 join public.knowledge_chunks ch on ch.id=k.chunk_id and ch.document_id=d.id and ch.user_id=s.owner_id
 join public.discovery_availability a on a.discovery_id=k.id and a.user_id=s.owner_id and a.state='livre'
 where length(trim(k.excerpt))>=20 and position(trim(k.excerpt) in ch.content)>0
 and (k.content_id is null or exists(select from bases where id=k.content_id))
 and not exists(select from public.knowledge_reviews r where r.discovery_id=k.id and r.blocked)
 and not exists(select from public.content_piece_plans plan where plan.user_id=s.owner_id and plan.discovery_ids @> array[k.id] and plan.status in ('planned','produced'))
 and not exists(select from public.knowledge_decisions kd where kd.user_id=s.owner_id and kd.brand_id=s.brand_id and kd.state='pending' and kd.ids @> array[k.id])
), used as materialized (
 select distinct md5(regexp_replace(lower(normalize(d.excerpt,NFC)),'[^[:alnum:]]','','g')) fingerprint
 from scope s join public.knowledge_discoveries d on d.user_id=s.owner_id and d.brand_id=s.brand_id
 join public.discovery_availability a on a.discovery_id=d.id and a.user_id=s.owner_id
 where a.state in ('usada','reservada') and d.excerpt is not null
), typed as materialized (
 select r.*,case
 when category in ('brand-voice','pilares-conteudo','exemplos-posts') or doc ~ '^(guia de conteúdo|revisão|setup |conteúdos |estilo |ideias de conteúdo|temas e visões)' then 'orientacao'
 when tags ? 'livro' and nullif(trim(book),'') is not null and part is not null then 'livro'
 when tags ? 'livro' then 'resumo'
 when tags ? 'depoimento' then 'depoimento'
 when tags ? 'case' then 'caso'
 when category='fundador-historia' then 'historia'
 when tags ? 'aula' then 'aula'
 when tags ? 'podcast' or doc ~ '^ep_[0-9]+' then 'podcast'
 when tags ? 'palestra' then 'palestra'
 when tags ? 'artigo' then 'artigo'
 when category='referencias-externas' then 'externo'
 else 'revisar' end origin,
 txt ~ '(equipes?|gestão|lideran|organizaç|companhia|empresa|negócio|fornecedor|diretoria|comitê|departamento|executiv|projeto|gerente|sócio|colaborador|reunião|acionista|estratégia|consultoria)' corporate,
 lower(normalize(excerpt,NFC)) ~ '(decidi(mos|u)?\M|cancele|cancelou|mudou|mudamos|implantou|implementou|implementamos|propôs|propusemos|passou a|substituiu|introduziu|iniciou|convidou|convidamos|reuniu|reunimos|suspendeu|alterou|negociou|sugeriu|trocou|criou|criamos|contratou|realizou|organizou|abrimos|definiu|construiu|reorganizou|transferiu|redefiniu|descentralizou|delegou|eliminou)' action,
 lower(normalize(excerpt,NFC)) ~ '(meu |minha |\meu\M|fui |percebi |decidi |vivi |aprendi |tive )' first_person,
 txt ~ '(gatilhos de comunica|perfil do avatar|persona alvo|instruções para|tom de voz|chamada para ação|diretriz de conteúdo|copywriting|\mcta\M|desconto|link na bio|matricule|inscreva-se)' guide,
 txt ~ '(@|https?://|[0-9]{7}|medicaç|diagnóstico médico|remédio|burnout|suicídio)' sensitive
 from raw r where not exists(select from used where used.fingerprint=r.fingerprint)
), pool as materialized (
 select t.*,to_tsvector('portuguese',left(txt,1800)) lex,
 coalesce(book,document_title) work_id
 from typed t where not guide and not sensitive and origin not in ('orientacao','resumo','revisar','externo')
), matches as materialized (
 select e.slug,e.curation_status,t.id,t.work_id,t.fingerprint,t.content_id,t.origin,t.kind,t.title,
 case when t.origin='depoimento' then 'consentimento_e_contexto'
      when t.origin='caso' or t.kind='caso' then 'anonimizacao_e_contexto'
      when t.origin='historia' then 'confirmar_experiencia'
      when t.origin in ('podcast','aula','palestra') then 'confirmar_locutor'
      else 'conferir_autoria_e_uso' end review,
 case when t.kind='caso' and t.action then 3 when t.kind in ('historia','caso','pergunta','pratica') then 2 else 0 end
 + case when length(t.excerpt) between 75 and 500 then 2 else 0 end
 + (select least(6,count(*)::int) from unnest(tsvector_to_array(e.terms)) x where length(x)>3 and t.lex @@ plainto_tsquery('simple',x))
 + (select least(4,count(*)::int) from unnest(tsvector_to_array(e.audience)) x where length(x)>3 and t.lex @@ plainto_tsquery('simple',x)) score
 from pool t cross join editorials e
 where (e.work is null or e.work=t.book)
 and case e.slug
  when 'trecho-livro-contextualizado' then t.origin='livro'
  when 'depoimento-narrativizado' then t.origin='depoimento' and t.kind in ('historia','caso') and t.first_person
  when 'historia-pessoal-vulneravel' then t.origin='historia' and t.kind='historia' and t.first_person
  when 'historia-pessoal-vulneravel-2' then t.origin='historia' and t.kind='historia' and t.first_person and t.corporate
  when 'bastidor-da-bee' then t.origin='historia' and t.first_person and lower(t.excerpt) ~ '(\mbee\M|nossa consultoria|meu sócio|nossos projetos|nossa empresa)'
  when 'case-anonimizado' then t.corporate and t.kind='caso' and t.origin in ('livro','caso','aula','podcast','palestra')
  when 'proximo-movimento-potente-e-possivel' then t.corporate and t.action and t.kind='caso' and t.origin in ('livro','caso','aula','podcast','palestra')
  when 'dinamica-organizacional-real' then t.corporate and t.kind in ('historia','caso') and t.origin in ('livro','caso','aula','podcast','palestra')
    and t.txt ~ '(conflito|pressão|resist|impasse|dilema|atraso|crise|competição|disputa|desalinhamento|tensão|diverg|dificuldade|estagna|interdepend)'
  when 'reflexao-filosofica-curta' then t.origin in ('livro','historia','aula','podcast') and t.kind in ('pergunta','conceito','pratica')
    and not t.corporate and lower(t.excerpt) ~ '(escolha|medo|vida|ego|autoria|consciência|identidade|liberdade)'
  when 'provocacao-de-crenca' then t.origin in ('livro','historia','aula','podcast','palestra','artigo') and
    (position('?' in t.excerpt)>0 or lower(t.excerpt) ~ '(crença|suposição|mito|premissa|ilusão|acreditamos|confundimos)')
  when 'diagnostico-sistemico' then t.corporate and t.origin in ('livro','aula','podcast','palestra','artigo')
    and lower(t.excerpt) ~ '(padrão|ciclo|sintoma|estrutura|consequência|incentivo|interdepend|silos|recorrente|planejamento estratégico)'
  else false end
), distinct_matches as materialized (
 select distinct on (slug,fingerprint) * from matches order by slug,fingerprint,(content_id is not null) desc,score desc,id
), ranked as (
 select m.*,row_number() over(partition by slug,work_id order by score desc,id) as work_rank
 from distinct_matches m
), shortlist as materialized (
 select *,row_number() over(partition by slug order by work_rank,score desc,id) as pos from ranked
), recent as materialized (
 select p.title,p.caption,pl.approach
 from scope s join public.user_posts p on s.owner_id=p.user_id
 left join public.content_piece_plans pl on pl.id=p.plan_id and pl.user_id=p.user_id
 left join public.campaigns c on c.id=p.campaign_id and c.user_id=p.user_id
 left join public.context_snapshots snap on snap.id=p.context_snapshot_id and snap.user_id=p.user_id
 where coalesce(p.profile_id,snap.profile_id,pl.profile_id,c.profile_id)=s.profile_id
 and (snap.id is null or snap.brand_id=s.brand_id)
 and p.status in ('published','scheduled','pending_approval')
 order by coalesce(p.published_at,p.scheduled_date,p.created_at) desc,p.id limit 120
), legacy as materialized (
 select lower(regexp_replace(p.caption,'[[:space:]]+',' ','g')) plain
 from scope s join public.user_posts p on p.user_id=s.owner_id and p.status='published'
 left join public.campaigns c on c.id=p.campaign_id and c.user_id=p.user_id
 left join public.content_piece_plans pl on pl.id=p.plan_id and pl.user_id=p.user_id
 where p.context_snapshot_id is null and coalesce(p.profile_id,pl.profile_id,c.profile_id) is null
 and (select count(*) from public.workspace_members m join public.brands b on b.workspace_id=m.workspace_id and b.status='active' where m.user_id=s.owner_id)=1
), past as materialized (
 select to_tsvector('portuguese',concat_ws(' ',title,caption,approach)) lex,
 lower(regexp_replace(concat_ws(' ',caption,approach),'[[:space:]]+',' ','g')) plain from recent
), candidates as materialized (
 select m.*, p.excerpt,p.summary,p.document_id,p.chunk_id,p.chunk_index,p.part,p.lex,
 array(select x from unnest(tsvector_to_array(to_tsvector('portuguese',p.title))) x where length(x)>3 and x not in ('sistem','sistêm','organiz','empres','lider','lideranç','transform','gestã','import','desafi','papel','conceit','impact','abord','prátic','desenvolv','model','relaç','sobr','organizacional','lideranc','empresarial','moment','form','trabalh','nov','process','real','problem','mudanc','mudanç','importanc','necessidad','transformaca','sistemic')) as terms
 from shortlist m join pool p using(id) where m.pos<=32
), novelty as materialized (
 select t.*,coalesce(h.hits,0) hits
 from candidates t left join lateral (
 select max((select count(*) from unnest(t.terms) x where v.lex @@ plainto_tsquery('simple',x))) hits,
 bool_or(length(t.excerpt)>=45 and position(lower(regexp_replace(trim(t.excerpt),'[[:space:]]+',' ','g')) in v.plain)>0) verbatim
 from past v) h on true
 where not coalesce(h.verbatim,false)
), unique_batch as (
 select distinct on (fingerprint) n.* from novelty n
 where not (cardinality(terms)>=3 and hits>=0.80*cardinality(terms))
 order by fingerprint,case when slug in ('trecho-livro-contextualizado','proximo-movimento-potente-e-possivel','bastidor-da-bee') then 0 else 1 end,pos,slug
), varied as (
 select u.*,row_number() over(partition by slug,origin order by pos+hits*2,score desc,id) origin_rank from unique_batch u
), final_rank as (
 select u.*,row_number() over (partition by slug order by origin_rank,pos+hits*2,score desc,id) pick from varied u
), sample as materialized (
 select * from final_rank where pick<=3
), anchor as materialized (
 select p.id,p.content_id,p.fingerprint,p.document_id,p.chunk_id,ch.embedding
 from pool p join public.knowledge_chunks ch on ch.id=p.chunk_id and ch.document_id=p.document_id
 where p.content_id is not null and ch.embedding is not null and p.origin not in ('depoimento','caso')
), possible as materialized (
 select s.id,a.content_id,max(1-(ch.embedding operator(public.<=>) a.embedding)) sim,
 count(distinct a.document_id) peers
 from sample s join public.knowledge_chunks ch on ch.id=s.chunk_id and ch.document_id=s.document_id
 join anchor a on a.fingerprint<>s.fingerprint and a.chunk_id<>s.chunk_id
 where s.content_id is null and ch.embedding is not null and s.origin not in ('depoimento','caso')
 and 1-(ch.embedding operator(public.<=>) a.embedding)>=0.78
 group by s.id,a.content_id
), related as (
 select p.*,b.title base_title,b.version_id,lexical.words
 from possible p join bases b on b.id=p.content_id join sample s on s.id=p.id
 cross join lateral (
   select array(select x from unnest(s.terms) x where
     to_tsvector('portuguese',concat_ws(' ',b.title,b.body->>'frase',left(b.body->>'texto',1200))) @@ plainto_tsquery('simple',x)) words
 ) lexical where cardinality(lexical.words)>=2 and s.origin<>'depoimento'
), associations as (
 select id,jsonb_agg(jsonb_build_object('base',base_title,'id',content_id,'version',version_id,
   'similaridade',round(sim::numeric,3),'termos',words) order by priority) suggestions
 from (select *,row_number() over (partition by id order by cardinality(words) desc,sim desc,content_id) priority from related) z
 where priority<=2 group by id
), report as (
 select s.slug,s.curation_status,s.pick,s.title,s.origin,s.work_id,s.part,s.id as discovery_id,s.document_id,s.chunk_id,s.chunk_index,
 s.content_id,b.version_id,b.title base_atual,s.review,s.fingerprint,s.hits,s.excerpt,a.suggestions,
 exists(select from legacy l where length(s.excerpt)>=45 and position(lower(regexp_replace(trim(s.excerpt),'[[:space:]]+',' ','g')) in l.plain)>0) prior_unknown,
 case when s.content_id is not null then 'vinculo_existente'
      when a.suggestions is not null then 'revisar_possivel_associacao'
      else 'oportunidade_sem_base' end as path
 from sample s left join associations a using(id) left join bases b on b.id=s.content_id
) select slug,curation_status,pick,origin,work_id,part,chunk_index,document_id,chunk_id,discovery_id,
 title,excerpt,review,prior_unknown,path,content_id,version_id,base_atual,suggestions
 from report order by slug,pick;
