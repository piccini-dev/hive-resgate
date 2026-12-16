-- Teste em instância descartável, sem alterações no acervo.
do $$ begin
 if public.knowledge_hash_151('') <> 'ztntfp0' then raise exception 'hash incompatível'; end if;
 if public.knowledge_hash_151('Liderança sistêmica') <> '1kibwhnj' then raise exception 'hash incompatível'; end if;
 if public.knowledge_hash_151('  silos\n') <> '19i9sjn9' then raise exception 'hash incompatível'; end if;
 if public.knowledge_hash_151('Integração 🐝') <> '5w7hmod' then raise exception 'hash incompatível'; end if;
 if public.knowledge_hash_151('A\n\nB') <> '90c22q6' then raise exception 'hash incompatível'; end if;
 if has_function_privilege('authenticated','public.inspect_knowledge_semantics_151(uuid,uuid,integer)','execute') or has_function_privilege('anon','public.inspect_knowledge_semantics_151(uuid,uuid,integer)','execute') then raise exception 'Diagnóstico exposto'; end if;
 if not has_function_privilege('service_role','public.inspect_knowledge_semantics_151(uuid,uuid,integer)','execute') then raise exception 'Diagnóstico indisponível'; end if;
 if exists(select from public.inspect_knowledge_semantics_151('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-000000000000',180)) then raise exception 'Escopo vazio vazou dados'; end if;
end $$;
