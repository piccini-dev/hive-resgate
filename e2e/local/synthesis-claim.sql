do $$ begin
 if has_function_privilege('anon','public.claim_knowledge_synthesis_151()','execute') or has_function_privilege('authenticated','public.claim_knowledge_synthesis_151()','execute') then raise exception 'Reserva exposta'; end if;
 if not has_function_privilege('service_role','public.claim_knowledge_synthesis_151()','execute') then raise exception 'Reserva indisponível'; end if;
 if exists(select from public.knowledge_cycles where synthesis_enabled) then raise exception 'Síntese não deve iniciar habilitada'; end if;
 if public.claim_knowledge_synthesis_151() is not null then raise exception 'Reserva executada sem habilitação'; end if;
end $$;

do $$ begin
 if has_function_privilege('anon','public.finish_knowledge_synthesis_151(uuid,text,text,integer,integer,jsonb,jsonb)','execute') or has_function_privilege('authenticated','public.finish_knowledge_synthesis_151(uuid,text,text,integer,integer,jsonb,jsonb)','execute') then raise exception 'Conclusão exposta'; end if;
 if public.finish_knowledge_synthesis_151('00000000-0000-0000-0000-000000000000','empty',null,null,null,null) is not null then raise exception 'Reserva inexistente concluída'; end if;
end $$;

do $$ begin
 if has_function_privilege('authenticated','public.apply_semantic_links_151(uuid,jsonb,uuid[])','execute') then raise exception 'Vínculo exposto'; end if;
 if public.apply_semantic_links_151('00000000-0000-0000-0000-000000000000','[]','{}')<>0 then raise exception 'Vínculo sem reserva'; end if;
end $$;
