-- #159: apenas banco descartável, depois da carga dos catálogos sintéticos.
begin;
do $$
declare u uuid; b uuid; doc uuid; original uuid; other uuid; next_run uuid; before_row jsonb; result jsonb; i integer;
begin
 if has_table_privilege('anon','public.knowledge_synthesis_retries','insert')
 or has_table_privilege('authenticated','public.knowledge_synthesis_retries','insert')
 or has_table_privilege('service_role','public.knowledge_synthesis_retries','insert')
 or has_table_privilege('authenticated','public.knowledge_synthesis_retries','select') then
   raise exception 'Autorizações internas expostas';
 end if;
 select s.user_id,br.id into u,b from public.user_settings s
 join public.workspace_members wm on wm.user_id=s.user_id and wm.role<>'viewer'
 join public.brands br on br.workspace_id=wm.workspace_id and br.status='active'
 where s.gemini_api_key='local-fake-key-no-ai'
 and (select count(*) from public.communication_profiles p where p.brand_id=br.id and p.status='active') between 1 and 8
 order by br.id limit 1;
 if u is null then raise exception 'Fixture sintética ausente'; end if;
 insert into public.knowledge_cycles(user_id,brand_id,synthesis_enabled) values(u,b,true)
 on conflict(user_id,brand_id) do update set synthesis_enabled=true;
 for i in 1..3 loop
   insert into public.knowledge_documents(user_id,brand_id,title) values(u,b,'Documento sintético '||i) returning id into doc;
   insert into public.knowledge_discoveries(user_id,brand_id,document_id,title,summary,kind)
   select u,b,doc,'Referência sintética '||i||'-'||j,'Descrição sintética de teste com conteúdo suficiente.', 'conceito'
   from generate_series(1,2) j;
 end loop;
 insert into public.knowledge_synthesis_runs(user_id,brand_id,state,started_at,finished_at,snapshot)
 values(u,b,'failed',now()-interval '1 hour',now()-interval '59 minutes','{}') returning id into original;
 select to_jsonb(r) into before_row from public.knowledge_synthesis_runs r where id=original;
 if public.claim_knowledge_synthesis_151() is not null then raise exception 'Falha sem autorização liberou nova rodada'; end if;
 insert into public.knowledge_synthesis_retries(failed_run_id,reason) values(original,'Autorização sintética para testar nova rodada');
 update public.knowledge_cycles set synthesis_enabled=false where user_id=u and brand_id=b;
 if public.claim_knowledge_synthesis_151() is not null then raise exception 'Exceção ignorou o gate'; end if;
 update public.knowledge_cycles set synthesis_enabled=true where user_id=u and brand_id=b;
 insert into public.knowledge_synthesis_runs(user_id,brand_id,state,started_at,finished_at,snapshot)
 values(u,b,'empty',now()-interval '30 minutes',now()-interval '29 minutes','{}') returning id into other;
 if public.claim_knowledge_synthesis_151() is not null then raise exception 'Exceção ignorou outra rodada recente'; end if;
 delete from public.knowledge_synthesis_runs where id=other; -- fixture descartável, não produção
 if exists(select from public.knowledge_synthesis_retries where failed_run_id=original and retry_run_id is not null) then
   raise exception 'Autorização consumida sem reserva';
 end if;
 result:=public.claim_knowledge_synthesis_151();
 next_run:=(result->>'run_id')::uuid;
 if next_run is null or next_run=original then raise exception 'Nova reserva ausente'; end if;
 if not exists(select from public.knowledge_synthesis_retries where failed_run_id=original and retry_run_id=next_run) then
   raise exception 'Nova rodada sem trilha de autorização';
 end if;
 if (select to_jsonb(r) from public.knowledge_synthesis_runs r where id=original) is distinct from before_row then
   raise exception 'Rodada original alterada';
 end if;
 perform public.finish_knowledge_synthesis_151(next_run,'failed',null,null,null,null);
 if public.claim_knowledge_synthesis_151() is not null then raise exception 'Exceção utilizada mais de uma vez'; end if;
 if (select count(*) from public.knowledge_synthesis_runs where user_id=u and brand_id=b)<>2 then
   raise exception 'Quantidade de reservas inesperada';
 end if;
end $$;
rollback;
