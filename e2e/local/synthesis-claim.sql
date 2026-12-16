do $$ begin
 if has_function_privilege('anon','public.claim_knowledge_synthesis_151()','execute') or has_function_privilege('authenticated','public.claim_knowledge_synthesis_151()','execute') then raise exception 'Reserva exposta'; end if;
 if not has_function_privilege('service_role','public.claim_knowledge_synthesis_151()','execute') then raise exception 'Reserva indisponível'; end if;
 if exists(select from public.knowledge_cycles where synthesis_enabled) then raise exception 'Síntese não deve iniciar habilitada'; end if;
 if public.claim_knowledge_synthesis_151() is not null then raise exception 'Reserva executada sem habilitação'; end if;
end $$;
