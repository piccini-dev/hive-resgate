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
