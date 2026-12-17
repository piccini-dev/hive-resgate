-- #169: uma fonte de acesso ao acervo validado, independente da origem do mãe.
-- A marca é a fronteira; perfil é voz/interlocutor. Não altera conteúdo ou versão.
create or replace view public.concept_access_161 with (security_invoker=true) as
with owner_brands as (
  select wm.user_id, array_agg(distinct b.id) as brand_ids
  from public.workspace_members wm
  join public.brands b on b.workspace_id=wm.workspace_id and b.status='active'
  group by wm.user_id
), eligible as (
  select c.* from public.contents c
  where c.status<>'discarded'
    and exists (select 1 from public.content_base_versions v
                where v.content_id=c.id and v.user_id=c.user_id and v.status='validated')
), concept_scopes as (
  select distinct v.user_id,v.content_id,v.brand_id
  from public.concept_versions v join eligible c on c.id=v.content_id and c.user_id=v.user_id
), legacy_scopes as (
  select c.user_id,c.id as content_id,
    coalesce(s.brand_id,p.brand_id,cp.brand_id,
      case when cardinality(ob.brand_ids)=1 then ob.brand_ids[1] end) as brand_id
  from eligible c
  left join public.context_snapshots s on s.id=c.context_snapshot_id and s.user_id=c.user_id
  left join public.communication_profiles p on p.id=c.profile_id
  left join public.campaigns ca on ca.id=c.campaign_id and ca.user_id=c.user_id
  left join public.communication_profiles cp on cp.id=ca.profile_id
  left join owner_brands ob on ob.user_id=c.user_id
  where not exists (select 1 from concept_scopes v where v.content_id=c.id and v.user_id=c.user_id)
    -- Contextos divergentes exigem revisão; não escolher a marca arbitrariamente.
    and (s.brand_id is null or p.brand_id is null or s.brand_id=p.brand_id)
    and (s.brand_id is null or cp.brand_id is null or s.brand_id=cp.brand_id)
    and (p.brand_id is null or cp.brand_id is null or p.brand_id=cp.brand_id)
), all_scopes as (
  select * from concept_scopes union select * from legacy_scopes
)
select distinct s.user_id,s.content_id,p.id as profile_id,s.brand_id
from all_scopes s
join public.communication_profiles p on p.brand_id=s.brand_id and p.status='active';

CREATE OR REPLACE FUNCTION public.adopt_content_base(p_version uuid, p_cycle uuid, p_idea uuid DEFAULT NULL::uuid)
 RETURNS content_base_uses
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v public.content_base_versions; cy public.campaign_cycles; r public.content_base_uses; ca public.campaigns; target uuid;
BEGIN
  SELECT * INTO v FROM public.content_base_versions WHERE id=p_version AND user_id=auth.uid() AND status='validated';
  SELECT * INTO cy FROM public.campaign_cycles WHERE id=p_cycle AND user_id=auth.uid();
  IF v.id IS NULL OR cy.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT404',MESSAGE='Base/ciclo não encontrado.'; END IF;
  SELECT * INTO ca FROM public.campaigns WHERE id=cy.campaign_id AND user_id=auth.uid();
  -- Só novas adoções do estoque; revisões/usos históricos preservam seu contrato.
  IF ca.metadata->>'content_source'='archive' AND NOT EXISTS (
    SELECT 1 FROM public.content_base_uses WHERE user_id=auth.uid() AND cycle_id=p_cycle AND content_id=v.content_id
  ) THEN
    target:=ca.profile_id;
    IF target IS NULL AND ca.metadata->>'kind'='avulso' THEN
      SELECT profile_id INTO target FROM public.ideas
      WHERE cycle_id=p_cycle AND user_id=auth.uid() AND profile_id IS NOT NULL
      ORDER BY created_at,id LIMIT 1;
    END IF;
    IF target IS NULL THEN
      SELECT p.id INTO target FROM public.communication_profiles p JOIN public.brands b ON b.id=p.brand_id
      JOIN public.workspace_members wm ON wm.workspace_id=b.workspace_id AND wm.user_id=auth.uid()
      WHERE b.status='active' AND p.status='active'
      ORDER BY b.is_default DESC,b.created_at ASC,b.id ASC,p.is_default DESC,p.created_at ASC,p.id ASC LIMIT 1;
    END IF;
    IF target IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.concept_access_161 a WHERE a.user_id=auth.uid() AND a.content_id=v.content_id AND a.profile_id=target
    ) THEN RAISE EXCEPTION USING ERRCODE='PT409',MESSAGE='Esta base não está disponível para a marca do ciclo.'; END IF;
  END IF;
  INSERT INTO public.content_base_uses(user_id,content_id,version_id,campaign_id,cycle_id,idea_id,origin,position)
  VALUES(auth.uid(),v.content_id,v.id,cy.campaign_id,cy.id,p_idea,'archive',coalesce((SELECT max(position)+1 FROM public.content_base_uses WHERE cycle_id=cy.id),0))
  ON CONFLICT(cycle_id,content_id) DO UPDATE SET version_id=excluded.version_id,idea_id=coalesce(excluded.idea_id,content_base_uses.idea_id) RETURNING * INTO r;
  IF p_idea IS NOT NULL THEN UPDATE public.ideas SET status='developed' WHERE id=p_idea AND user_id=auth.uid() AND cycle_id=cy.id; END IF;
  RETURN r;
END $function$;
