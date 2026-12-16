-- Suspensão sem apagar registros de auditoria.
begin;
update public.knowledge_cycles set synthesis_enabled=false where synthesis_enabled;
drop function if exists public.claim_knowledge_synthesis_151();
commit;
