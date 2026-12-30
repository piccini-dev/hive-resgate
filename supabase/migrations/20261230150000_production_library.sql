-- Fontes diretas. O perfil, o ciclo e a reserva continuam obrigatórios.
alter table public.content_piece_plans add column if not exists library_chunk_id uuid;
alter table public.content_piece_plans alter column content_id drop not null;
alter table public.content_piece_plans drop constraint if exists production_source_required;
alter table public.content_piece_plans add constraint production_source_required check (
 (content_id is not null and library_chunk_id is null) or
 (content_id is null and library_chunk_id is not null and source_base_version_id is null
  and cardinality(discovery_ids)<=1 and profile_id is not null and context_snapshot_id is not null
  and production_batch_id is not null and acj_primary is not null)
);

-- Uma única regra de leitura para busca, aprovação e redação. Permissões do chamador.
create or replace function public.production_library(p_user uuid,p_profile uuid,p_cycle uuid,
 p_embedding vector default null,p_chunk uuid default null,p_read boolean default false)
returns table(id uuid,document_id uuid,document_title text,category text,excerpt text,
 discovery_id uuid,headline text,summary text,similarity float)
language sql stable security invoker set search_path=public as $$
with eligible as materialized (
 select d.id,d.title,d.metadata->>'category' as category,d.is_global,d.brand_id
 from knowledge_documents d join communication_profiles p on p.brand_id=d.brand_id
 join brands b on b.id=p.brand_id
 where p.id=p_profile and p.status='active' and not d.archived
 and (p_user=auth.uid() or current_user in ('service_role','postgres'))
 and exists(select 1 from workspace_members m where m.workspace_id=b.workspace_id and m.user_id=p_user)
 and exists(select 1 from campaign_cycles cy join campaigns ca on ca.id=cy.campaign_id
   where cy.id=p_cycle and cy.user_id=p_user and ca.user_id=p_user and (ca.profile_id is null or ca.profile_id=p_profile))
), chunks as materialized (
 select k.id,d.id doc,d.title,d.category,k.content,
 coalesce(1-(k.embedding <=> p_embedding),0)::float sim
 from eligible d join knowledge_chunks k on k.document_id=d.id
 where (k.user_id=p_user or d.is_global) and (p_chunk is null or k.id=p_chunk)
 and nullif(trim(k.content),'') is not null
 and (p_read or not exists(select 1 from content_piece_plans pl
 where pl.user_id=p_user and pl.library_chunk_id=k.id and
 (pl.status='produced' or (pl.status='planned' and pl.cycle_id is distinct from p_cycle))))
), src as (
 select c.id,c.doc,c.title,c.category,c.content,k.id did,k.title headline,k.summary,c.sim
 from chunks c left join knowledge_discoveries k on k.chunk_id=c.id and k.document_id=c.doc and k.user_id=p_user
 left join discovery_availability a on a.discovery_id=k.id
 where k.id is null or (k.status='active' and (p_read or a.state='livre' or (a.state='reservada' and a.reserved_cycle_id=p_cycle)))
), ranked as (
 select *,row_number() over(partition by doc,(did is null) order by sim desc,random()) rn from src
)
select id,doc,title,category,content,did,headline,summary,sim from ranked
order by (rn<=2) desc,sim desc,random() limit 420
$$;
revoke all on function public.production_library(uuid,uuid,uuid,vector,uuid,boolean) from public,anon;
grant execute on function public.production_library(uuid,uuid,uuid,vector,uuid,boolean) to authenticated,service_role;
CREATE OR REPLACE FUNCTION public.approve_cycle_production(p_cycle uuid, p_command uuid, p_expected_updated timestamp with time zone, p_bases jsonb, p_items jsonb, p_replace uuid[] DEFAULT '{}'::uuid[])
 RETURNS campaign_cycles
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE cy public.campaign_cycles; c public.contents; v public.content_base_versions;
  b jsonb; item jsonb; payload text; pos int := 0; bid uuid; old_id uuid;
  d jsonb; used uuid[] := '{}'; taken text := 'O material escolhido não está mais disponível. Peça outra proposta.';
BEGIN
  SELECT * INTO cy FROM public.campaign_cycles WHERE id=p_cycle AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ciclo não encontrado.' USING ERRCODE='PT404'; END IF;
  IF p_command IS NULL OR p_replace IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 40
     OR jsonb_typeof(p_bases) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Selecione de 1 a 40 peças e confira suas bases.' USING ERRCODE='PT422';
  END IF;
  payload := md5(jsonb_build_object('items',p_items,'bases',p_bases,'replace',p_replace)::text);
  IF cy.plan->'production'->>'batch_id'=p_command::text THEN
    IF cy.plan->'production'->>'payload_hash' IS DISTINCT FROM payload THEN
      RAISE EXCEPTION 'Este comando já aprovou outra proposta.' USING ERRCODE='PT409';
    END IF;
    RETURN cy;
  END IF;
  IF cy.updated_at IS DISTINCT FROM p_expected_updated THEN
    RAISE EXCEPTION 'O ciclo mudou em outra tela. Atualize antes de aprovar.' USING ERRCODE='PT409';
  END IF;
  -- Require the exact set shown in the confirmation, including a concurrent new draft.
  PERFORM 1 FROM public.user_posts WHERE cycle_id=p_cycle AND user_id=auth.uid() ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.user_posts WHERE id=ANY(p_replace) AND
      (cycle_id IS DISTINCT FROM p_cycle OR user_id IS DISTINCT FROM auth.uid() OR status NOT IN ('draft','pending_approval','idea')))
     OR (SELECT count(*) FROM public.user_posts WHERE id=ANY(p_replace)) <> cardinality(p_replace) THEN
    RAISE EXCEPTION 'A substituição contém peça protegida ou indisponível. Atualize a proposta.' USING ERRCODE='PT409';
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_posts WHERE cycle_id=p_cycle AND status IN ('draft','pending_approval','idea')
             AND NOT (id=ANY(p_replace)) AND COALESCE(metadata->>'delivery_of','')='') THEN
    RAISE EXCEPTION 'Confira as peças pendentes antes de substituir a produção.' USING ERRCODE='PT409';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_bases) x GROUP BY x->>'id' HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Há bases duplicadas na proposta.' USING ERRCODE='PT422';
  END IF;
  FOR b IN SELECT value FROM jsonb_array_elements(p_bases) ORDER BY value->>'id' LOOP
    SELECT * INTO c FROM public.contents WHERE id=(b->>'id')::uuid AND user_id=auth.uid() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Base não encontrada.' USING ERRCODE='PT404'; END IF;
    IF NULLIF(b->>'version_id','') IS NOT NULL THEN
      SELECT * INTO v FROM public.content_base_versions WHERE id=(b->>'version_id')::uuid
        AND content_id=c.id AND user_id=auth.uid() AND status='validated';
      IF NOT FOUND OR v.body IS DISTINCT FROM b->'body' OR NOT EXISTS
        (SELECT 1 FROM public.content_base_uses WHERE cycle_id=p_cycle AND content_id=c.id AND version_id=v.id AND user_id=auth.uid()) THEN
        RAISE EXCEPTION 'A versão da base mudou. Atualize antes de aprovar.' USING ERRCODE='PT409';
      END IF;
    ELSE
      IF c.cycle_id IS DISTINCT FROM p_cycle OR c.status <> 'validated' OR c.body IS DISTINCT FROM b->'body' THEN
        RAISE EXCEPTION 'A base precisa estar validada neste ciclo.' USING ERRCODE='PT409';
      END IF;
      SELECT * INTO v FROM public.content_base_versions WHERE content_id=c.id AND status='validated' AND body=c.body ORDER BY ordinal DESC LIMIT 1;
      IF NOT FOUND THEN
        INSERT INTO public.content_base_versions(content_id,user_id,draft_cycle_id,ordinal,body,considered,context_snapshot_id,note,status,validated_at)
        SELECT c.id,auth.uid(),p_cycle,COALESCE(max(ordinal),0)+1,c.body,c.considered,c.context_snapshot_id,
          'Preservação de base já validada antes da produção por formatos.','validated',now()
        FROM public.content_base_versions WHERE content_id=c.id RETURNING * INTO v;
      END IF;
      INSERT INTO public.content_base_uses(user_id,content_id,version_id,campaign_id,cycle_id,idea_id,origin,position)
      VALUES(auth.uid(),c.id,v.id,cy.campaign_id,p_cycle,c.idea_id,'legacy',c.position)
      ON CONFLICT(cycle_id,content_id) DO UPDATE SET version_id=excluded.version_id;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x GROUP BY x->>'content_id',x->>'platform',x->>'format',x->>'editorial_slug',lower(trim(x->>'approach')) HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Há peças com a mesma abordagem na proposta. Diferencie sua contribuição.' USING ERRCODE='PT422';
  END IF;
  -- Material da peça: 0 a 2 descobertas livres do próprio conteúdo-mãe, sem repetir no lote.
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    d := COALESCE(NULLIF(item->'discovery_ids','null'::jsonb),'[]'::jsonb);
    IF jsonb_typeof(d)<>'array' THEN RAISE EXCEPTION '%', taken USING ERRCODE='PT409'; END IF;
    IF jsonb_array_length(d)>2 OR EXISTS (SELECT 1 FROM jsonb_array_elements(d) e
        WHERE jsonb_typeof(e)<>'string' OR (e#>>'{}') !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$') THEN
      RAISE EXCEPTION '%', taken USING ERRCODE='PT409';
    END IF;
    used := used || ARRAY(SELECT (e#>>'{}')::uuid FROM jsonb_array_elements(d) e);
  END LOOP;
  IF cardinality(used) <> (SELECT count(DISTINCT x) FROM unnest(used) AS u(x)) THEN
    RAISE EXCEPTION '%', taken USING ERRCODE='PT409';
  END IF;
  -- A trava serializa dois ciclos aprovando o mesmo material; o segundo já enxerga a reserva do primeiro.
  PERFORM 1 FROM public.knowledge_discoveries WHERE id=ANY(used) ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(NULLIF(x->'discovery_ids','null'::jsonb),'[]'::jsonb)) e(id)
      WHERE NOT EXISTS (SELECT 1 FROM public.knowledge_discoveries k JOIN public.discovery_availability a ON a.discovery_id=k.id
        WHERE k.id=e.id::uuid AND k.user_id=auth.uid() AND k.status='active'
          AND (x->>'content_id' IS NULL OR k.content_id=(x->>'content_id')::uuid)
          AND (a.state='livre' OR (a.state='reservada' AND a.reserved_cycle_id=p_cycle)))) THEN
    RAISE EXCEPTION '%', taken USING ERRCODE='PT409';
  END IF;
  PERFORM 1 FROM public.knowledge_chunks WHERE id IN
    (SELECT (x->>'library_chunk_id')::uuid FROM jsonb_array_elements(p_items) x)
    ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x WHERE x->>'library_chunk_id' IS NOT NULL
       GROUP BY x->>'library_chunk_id' HAVING count(*)>1) THEN
    RAISE EXCEPTION '%',taken USING ERRCODE='PT409';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    bid := (item->>'content_id')::uuid;
    IF bid IS NULL THEN
      IF item->>'library_chunk_id' IS NULL OR item->>'intent_scope' IS DISTINCT FROM 'recorte'
        OR NOT EXISTS (SELECT 1 FROM public.production_library(auth.uid(),(item->>'profile_id')::uuid,
            p_cycle,NULL,(item->>'library_chunk_id')::uuid,false) s
          WHERE COALESCE(item->'discovery_ids','[]'::jsonb)=
            CASE WHEN s.discovery_id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(s.discovery_id) END)
      THEN RAISE EXCEPTION '%',taken USING ERRCODE='PT409'; END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_bases) base_item WHERE base_item->>'id'=bid::text) OR
       NOT EXISTS (SELECT 1 FROM public.content_base_uses WHERE cycle_id=p_cycle AND content_id=bid AND user_id=auth.uid()) THEN
      RAISE EXCEPTION 'Peça sem base validada na proposta.' USING ERRCODE='PT422';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.design_variacoes WHERE manifestacao_id=item->>'template_family' AND ativo AND status='frozen') THEN
      RAISE EXCEPTION 'Esta família não tem receita pronta nesta marca.' USING ERRCODE='PT422';
    END IF;
    IF COALESCE(trim(item->>'approach'),'')='' OR COALESCE(trim(item->>'purpose'),'')='' OR
       COALESCE(item->>'format','') NOT IN ('image','carousel','story') OR
       NOT EXISTS (SELECT 1 FROM public.format_capabilities WHERE platform=item->>'platform' AND format=item->>'format') OR
       COALESCE(item->>'template_family','') NOT IN ('M01','M02','M03','M05') THEN
      RAISE EXCEPTION 'Confira abordagem, propósito, plataforma, formato e família visual.' USING ERRCODE='PT422';
    END IF;
    IF COALESCE(item->>'editorial_slug','')='' OR NOT EXISTS
       (SELECT 1 FROM public.bee_editorials WHERE slug=item->>'editorial_slug') THEN
      RAISE EXCEPTION 'Escolha uma editoria disponível para a peça.' USING ERRCODE='PT422';
    END IF;
    IF item->>'intent_scope'='recorte' AND NULLIF(item->>'acj_primary','') IS NULL THEN RAISE EXCEPTION 'Escolha a intenção deste recorte.' USING ERRCODE='PT422'; END IF;
    IF EXISTS (SELECT 1 FROM public.content_piece_plans WHERE production_batch_id=p_command AND position=pos) THEN
      RAISE EXCEPTION 'Comando de produção já utilizado.' USING ERRCODE='PT409';
    END IF;
    IF NULLIF(item->>'context_snapshot_id','') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.context_snapshots WHERE id=(item->>'context_snapshot_id')::uuid AND user_id=auth.uid()
        AND campaign_id=cy.campaign_id AND profile_id=(item->>'profile_id')::uuid) THEN
      RAISE EXCEPTION 'A voz desta produção não corresponde à campanha.' USING ERRCODE='PT409';
    END IF;
    SELECT version_id INTO old_id FROM public.content_base_uses WHERE cycle_id=p_cycle AND content_id=bid;
    INSERT INTO public.content_piece_plans(user_id,content_id,campaign_id,cycle_id,account_id,platform,format,approach,purpose,architecture,
      origin,status,position,source_base_version_id,production_batch_id,template_family,editorial_slug,context_snapshot_id,profile_id,acj_primary,acj_secondary,acj_rationale,library_chunk_id,discovery_ids)
    VALUES(auth.uid(),bid,cy.campaign_id,p_cycle,NULL,item->>'platform',item->>'format',left(item->>'approach',240),left(item->>'purpose',600),
      CASE WHEN item->>'format'<>'image' THEN COALESCE(NULLIF(item->>'architecture',''),'conceito') END,
      'hive','planned',pos,old_id,p_command,item->>'template_family',item->>'editorial_slug',NULLIF(item->>'context_snapshot_id','')::uuid,NULLIF(item->>'profile_id','')::uuid,NULLIF(item->>'acj_primary',''),NULLIF(item->>'acj_secondary',''),NULLIF(item->>'acj_rationale',''),
      (item->>'library_chunk_id')::uuid, ARRAY(SELECT e::uuid FROM jsonb_array_elements_text(COALESCE(NULLIF(item->'discovery_ids','null'::jsonb),'[]'::jsonb)) e));
    pos := pos+1;
  END LOOP;
  -- Explicit user confirmation archives only the selected unapproved material; nothing is deleted.
  UPDATE public.user_posts SET status='archived',metadata=COALESCE(metadata,'{}')||jsonb_build_object('replaced_by_batch',p_command,'replaced_at',now())
    WHERE id=ANY(p_replace);
  UPDATE public.content_piece_plans SET status='removed' WHERE cycle_id=p_cycle AND production_batch_id IS DISTINCT FROM p_command
    AND (post_id IS NULL OR post_id=ANY(p_replace)) AND status<>'removed';
  UPDATE public.campaign_cycles SET status='producing',plan=COALESCE(plan,'{}')||jsonb_build_object('production',
    jsonb_build_object('version',2,'status','approved','batch_id',p_command,'payload_hash',payload,'approved_at',now(),'count',pos,'replaced_posts',p_replace))
    WHERE id=p_cycle RETURNING * INTO cy;
  RETURN cy;
END $function$
;
CREATE OR REPLACE FUNCTION public.reserve_production_piece(p_plan uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE pl public.content_piece_plans; cy public.campaign_cycles; p public.user_posts; claim uuid;
BEGIN
  SELECT * INTO pl FROM public.content_piece_plans WHERE id=p_plan AND user_id=auth.uid();
  PERFORM 1 FROM public.campaign_cycles WHERE id=pl.cycle_id AND user_id=auth.uid() FOR UPDATE;
  SELECT * INTO pl FROM public.content_piece_plans WHERE id=p_plan AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item de produção não encontrado.' USING ERRCODE='PT404'; END IF;
  SELECT * INTO cy FROM public.campaign_cycles WHERE id=pl.cycle_id AND user_id=auth.uid();
  IF cy.plan->'production'->>'batch_id' IS DISTINCT FROM pl.production_batch_id::text OR pl.status='removed' THEN
    RAISE EXCEPTION 'Esta proposta não é mais a produção aprovada.' USING ERRCODE='PT409';
  END IF;
  IF pl.post_id IS NOT NULL THEN
    SELECT * INTO p FROM public.user_posts WHERE id=pl.post_id AND user_id=auth.uid();
    IF pl.status='produced' OR p.status IN ('approved','scheduled','published') THEN RETURN jsonb_build_object('piece',to_jsonb(p),'claim',NULL,'done',true); END IF;
  END IF;
  IF pl.generation_claim IS NOT NULL AND pl.generation_until>now() THEN
    RAISE EXCEPTION 'Esta peça está sendo produzida em outra tela. Aguarde e atualize.' USING ERRCODE='PT409';
  END IF;
  claim := gen_random_uuid();
  IF p.id IS NULL THEN
    INSERT INTO public.user_posts(user_id,platform,format,status,title,caption,content_id,campaign_id,cycle_id,account_id,piece_role,plan_id,
      text_approved,image_approved,image_status,script_status,narrative_architecture,context_snapshot_id,profile_id,metadata)
    SELECT auth.uid(),pl.platform,pl.format,'pending_approval',COALESCE(c.title,left(pl.approach,120)),'',pl.content_id,pl.campaign_id,pl.cycle_id,NULL,'unfold',pl.id,
      false,false,'pending',CASE WHEN pl.format IN ('carousel','story') THEN 'draft' END,pl.architecture,COALESCE(pl.context_snapshot_id,c.context_snapshot_id),COALESCE(pl.profile_id,c.profile_id),
      jsonb_build_object('production_flow','base_v2','source_base_version_id',pl.source_base_version_id,'production_batch_id',pl.production_batch_id,
        'editorial_slug',pl.editorial_slug,'template_family',pl.template_family,'review_stage',CASE WHEN pl.format='image' THEN 'text' ELSE 'script' END)
    FROM (SELECT 1) seed LEFT JOIN public.contents c ON c.id=pl.content_id AND c.user_id=auth.uid() WHERE pl.library_chunk_id IS NOT NULL OR c.id IS NOT NULL RETURNING * INTO p;
  END IF;
  UPDATE public.content_piece_plans SET post_id=p.id,generation_claim=claim,generation_until=now()+interval '15 minutes',generation_error=NULL WHERE id=p_plan;
  RETURN jsonb_build_object('piece',to_jsonb(p),'claim',claim,'done',false);
END $function$
;
