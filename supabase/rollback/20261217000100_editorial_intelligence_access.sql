-- #169: restabelece exatamente o acesso anterior, sem alterar dados.
create or replace view public.concept_access_161 with (security_invoker=true) as
select distinct v.user_id,v.content_id,p.id as profile_id,v.brand_id
from public.concept_versions v
join public.communication_profiles p on p.brand_id=v.brand_id and p.status='active'
join public.contents c on c.id=v.content_id and c.user_id=v.user_id and c.status='validated';

CREATE OR REPLACE FUNCTION public.adopt_content_base(p_version uuid, p_cycle uuid, p_idea uuid DEFAULT NULL::uuid)
 RETURNS content_base_uses
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v public.content_base_versions; cy public.campaign_cycles; r public.content_base_uses;
BEGIN
  SELECT * INTO v FROM public.content_base_versions WHERE id=p_version AND user_id=auth.uid() AND status='validated';
  SELECT * INTO cy FROM public.campaign_cycles WHERE id=p_cycle AND user_id=auth.uid();
  IF v.id IS NULL OR cy.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT404',MESSAGE='Base/ciclo não encontrado.'; END IF;
  INSERT INTO public.content_base_uses(user_id,content_id,version_id,campaign_id,cycle_id,idea_id,origin,position)
  VALUES(auth.uid(),v.content_id,v.id,cy.campaign_id,cy.id,p_idea,'archive',coalesce((SELECT max(position)+1 FROM public.content_base_uses WHERE cycle_id=cy.id),0))
  ON CONFLICT(cycle_id,content_id) DO UPDATE SET version_id=excluded.version_id,idea_id=coalesce(excluded.idea_id,content_base_uses.idea_id) RETURNING * INTO r;
  IF p_idea IS NOT NULL THEN UPDATE public.ideas SET status='developed' WHERE id=p_idea AND user_id=auth.uid() AND cycle_id=cy.id; END IF;
  RETURN r;
END $function$;
