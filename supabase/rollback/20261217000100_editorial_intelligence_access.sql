-- #169: restabelece exatamente o acesso anterior, sem alterar dados.
create or replace view public.concept_access_161 with (security_invoker=true) as
select distinct v.user_id,v.content_id,p.id as profile_id,v.brand_id
from public.concept_versions v
join public.communication_profiles p on p.brand_id=v.brand_id and p.status='active'
join public.contents c on c.id=v.content_id and c.user_id=v.user_id and c.status='validated';
