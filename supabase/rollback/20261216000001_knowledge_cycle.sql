-- Desativar primeiro a renovação. Preservar decisões, rascunhos, histórico e vínculos.
create or replace function public.refresh_knowledge_cycle() returns integer language sql as $$select 0$$;
revoke execute on function public.curate_knowledge(text,uuid,uuid[],uuid,uuid,text,text,text) from authenticated;
