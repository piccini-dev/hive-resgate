-- Reverte o portão sem perder histórico de custos; não apaga coluna nem tentativas.
CREATE OR REPLACE FUNCTION hive_ops.acceleration_status_161(u uuid, b uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'hive_ops'
AS $function$
declare c hive_ops.concept_acceleration_161; attempts bigint; calls_24h bigint; spent bigint; misses bigint; in_trial boolean;
begin
 select * into c from hive_ops.concept_acceleration_161 where user_id=u and brand_id=b;
 if not found then return 'legacy';end if;
 in_trial:=now()<c.trial_until;
 select count(*),count(*) filter(where a.started_at>now()-interval '24 hours'),
 coalesce(sum(a.tokens) filter(where a.started_at>=case when in_trial then c.started_at else greatest(c.trial_until,now()-interval '30 days') end),0)
 into attempts,calls_24h,spent
 from public.concept_attempts a join public.concept_jobs j on j.id=a.job_id
 where j.user_id=u and j.brand_id=b and j.payload->>'authorial'='true' and a.started_at>=c.started_at;
 select count(*) into misses from (
 select a.outcome from public.concept_attempts a join public.concept_jobs j on j.id=a.job_id where j.user_id=u and j.brand_id=b
 and j.payload->>'authorial'='true' and a.started_at>=c.started_at and a.finished_at is not null
 order by a.started_at desc,a.id desc limit 20
 ) last20 where outcome not in ('pending','automatic','approved');
 return hive_ops.acceleration_gate_161(c.mode,attempts,calls_24h,spent,misses,in_trial);
end $function$;