-- Apenas ambiente local com catálogo sintético, tudo revertido ao final.
begin;
do $$
declare u uuid; b uuid; doc uuid; i int; job jsonb; aid uuid; proposal jsonb; did uuid; base uuid; v uuid; ids jsonb; prior uuid; legacy uuid; voice uuid; voice2 uuid; lv uuid; other_brand uuid; other_emitter uuid; other_front uuid; other_voice uuid; target_campaign uuid; target_cycle uuid; allowed_campaign uuid; allowed_cycle uuid; unscoped uuid;
begin
 select s.user_id,br.id into u,b from public.user_settings s
 join public.workspace_members wm on wm.user_id=s.user_id and wm.role<>'viewer'
 join public.brands br on br.workspace_id=wm.workspace_id and br.status='active'
 where s.gemini_api_key='local-fake-key-no-ai' order by br.id limit 1;
 if u is null then raise exception 'Fixture ausente';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.knowledge_cycles(user_id,brand_id,synthesis_enabled) values(u,b,true)
 on conflict(user_id,brand_id) do update set synthesis_enabled=true;
 if public.claim_concept_161() is not null then raise exception 'Chamada sem trabalho';end if;
 for i in 1..3 loop
  insert into public.knowledge_documents(user_id,brand_id,title) values(u,b,'Aula sintética '||i) returning id into doc;
  insert into public.knowledge_discoveries(user_id,brand_id,document_id,title,summary,kind,tags)
   select u,b,doc,'Análise '||i||'-'||j,'Exemplo sintético sobre confiança e desempenho '||i||'-'||j,
   (array['conceito','caso','pratica'])[i],array['confiança','desempenho'] from generate_series(1,2)j;
  perform public.plan_concepts_161(u,b);
  if public.claim_concept_161() is not null then raise exception 'Orçamento desligado';end if;
 end loop;
 update public.knowledge_cycles set daily_calls_161=10,daily_tokens_161=700000 where user_id=u and brand_id=b;
 job:=public.claim_concept_161();
 if job is null or public.claim_concept_161() is not null then raise exception 'Reserva incorreta';end if;
 aid:=(job->>'run_id')::uuid;
 select jsonb_agg(x->>'id') into ids from jsonb_array_elements(job->'input'->'sources') x;
 proposal:=jsonb_build_object('title','Confiança nas organizações','thesis',repeat('Uma ideia abrangente. ',18),'distinction',repeat('Uma diferença. ',8),
 'ids',ids,'subthemes',jsonb_build_array(
 jsonb_build_object('title','Primeiro ângulo','ids',jsonb_build_array(ids->0,ids->1)),
 jsonb_build_object('title','Segundo ângulo','ids',jsonb_build_array(ids->2,ids->3)),
 jsonb_build_object('title','Terceiro ângulo','ids',jsonb_build_array(ids->4,ids->5))),'applications',jsonb_build_array('um','dois','três'));
 did:=public.finish_concept_161(aid,'proposed','mock',10,20,proposal);
 if did is null or did is distinct from public.finish_concept_161(aid,'failed','mock',0,0,null) then raise exception 'Repetição de conclusão';end if;
 insert into public.concept_jobs(user_id,brand_id,signature,context_key,payload) values(u,b,'independente','teste',job->'input');
 aid:=(public.claim_concept_161()->>'run_id')::uuid;
 if aid is null then raise exception 'Pendência bloqueou a marca';end if;
 perform public.finish_concept_161(aid,'failed','mock',0,0,null);
 if public.claim_concept_161() is not null then raise exception 'Tentativa prematura';end if;
 update public.concept_jobs set available_at=now() where user_id=u and signature='independente';
 aid:=(public.claim_concept_161()->>'run_id')::uuid;
 if aid is null then raise exception 'Recuperação ausente';end if;
 perform public.finish_concept_161(aid,'failed','mock',0,0,null);
 if not exists(select from public.concept_jobs where signature='independente' and state='failed') then raise exception 'Falha não registrada';end if;
 base:=public.decide_concept_161(did,'approve');
 if base is null or base is distinct from public.decide_concept_161(did,'approve') then raise exception 'Repetição de aprovação';end if;
 select version_id into v from public.concept_versions where decision_id=did;
 if (select count(*) from public.concept_evidence where version_id=v)<>6 then raise exception 'Proveniência';end if;
 if (select count(*) from public.knowledge_discoveries where concept_version_id=v)<>3 then raise exception 'Recortes';end if;
 if (select count(*) from public.concept_access_161 where content_id=base)<>(select count(*) from public.communication_profiles where brand_id=b and status='active') then raise exception 'Perfis';end if;
 insert into public.concept_jobs(user_id,brand_id,signature,context_key,payload) values(u,b,'nova','teste',(job->'input')||jsonb_build_object('bases',public.concept_catalog_161(u,b)));
 aid:=(public.claim_concept_161()->>'run_id')::uuid;
 did:=public.finish_concept_161(aid,'proposed','mock',10,20,proposal||jsonb_build_object('target',base,'thesis',repeat('Uma tese bem mais ampla. ',18)));
 if did is null or public.decide_concept_161(did,'approve') is distinct from base then raise exception 'Evolução';end if;
 if (select count(*) from public.concept_evidence where content_id=base)<>12 then raise exception 'Reuso de evidências';end if;
 perform public.decide_concept_161(did,'undo');
 if (select count(*) from public.content_base_versions where content_id=base)<>3 or
 (select body from public.content_base_versions where content_id=base and ordinal=3) is distinct from (select body from public.content_base_versions where id=v)
 then raise exception 'Reversão';end if;
 -- Dados sintéticos para validar acesso e adoção entre perfis/marcas.
 select id into voice from public.communication_profiles where brand_id=b and status='active' order by id limit 1;
 if voice is null then raise exception 'Perfil de teste ausente';end if;
 insert into public.communication_profiles(brand_id,emitter_id,front_id,name,status)
  select brand_id,emitter_id,front_id,'Segunda voz sintética 169','active'
  from public.communication_profiles where id=voice returning id into voice2;
 insert into public.contents(user_id,title,status,validation_format,body,profile_id,metadata)
  values(u,'Mãe anterior ao contrato','validated','knowledge_base',jsonb_build_object('frase','Tese sintética','texto','Base legada'),voice,'{"purpose":"knowledge_base"}') returning id into legacy;
 insert into public.content_base_versions(content_id,user_id,ordinal,body,status,validated_at)
  values(legacy,u,1,jsonb_build_object('frase','Tese sintética','texto','Base legada'),'validated',now()) returning id into lv;
 -- Uma segunda marca no mesmo workspace e com o mesmo produtor.
 insert into public.brands(workspace_id,name,slug)
  select workspace_id,'Marca sintética distinta','fixture-inteligencia-169' from public.brands where id=b returning id into other_brand;
 insert into public.emitters(brand_id,kind,name)
  values(other_brand,'person','Autor sintético') returning id into other_emitter;
 insert into public.business_fronts(brand_id,name,slug)
  values(other_brand,'Frente sintética','fixture-169') returning id into other_front;
 insert into public.communication_profiles(brand_id,emitter_id,front_id,name,status)
  values(other_brand,other_emitter,other_front,'Voz sintética distinta','active') returning id into other_voice;
 insert into public.contents(user_id,title,status,validation_format,body,metadata)
  values(u,'Mãe sem atribuição','validated','knowledge_base',jsonb_build_object('frase','Tese sem marca','texto','Legado ambíguo'),'{"purpose":"knowledge_base"}') returning id into unscoped;
 insert into public.content_base_versions(content_id,user_id,ordinal,body,status,validated_at)
  values(unscoped,u,1,jsonb_build_object('frase','Tese sem marca','texto','Legado ambíguo'),'validated',now());
 insert into public.campaigns(user_id,name,profile_id,metadata)
  values(u,'Campanha sintética outra marca',other_voice,'{"content_source":"archive"}') returning id into target_campaign;
 insert into public.campaign_cycles(user_id,campaign_id,idx,start_date,end_date)
  values(u,target_campaign,1,current_date,current_date+6) returning id into target_cycle;
 insert into public.campaigns(user_id,name,profile_id,metadata)
  values(u,'Campanha sintética segunda voz',voice2,'{"content_source":"archive"}') returning id into allowed_campaign;
 insert into public.campaign_cycles(user_id,campaign_id,idx,start_date,end_date)
  values(u,allowed_campaign,1,current_date,current_date+6) returning id into allowed_cycle;
 perform set_config('hive.test_legacy',legacy::text,true);
 perform set_config('hive.test_version',lv::text,true);
 perform set_config('hive.test_brand',b::text,true);
 perform set_config('hive.test_voice',voice2::text,true);
 perform set_config('hive.test_other_voice',other_voice::text,true);
 perform set_config('hive.test_unscoped',unscoped::text,true);
 perform set_config('hive.test_allowed_cycle',allowed_cycle::text,true);
 perform set_config('hive.test_target_cycle',target_cycle::text,true);
end $$;

-- A consulta e a RPC devem funcionar sob a credencial do produtor, não como postgres.
set local role authenticated;
do $$
declare v_legacy uuid:=current_setting('hive.test_legacy')::uuid;
 v_version uuid:=current_setting('hive.test_version')::uuid;
 v_brand uuid:=current_setting('hive.test_brand')::uuid;
 v_voice uuid:=current_setting('hive.test_voice')::uuid;
 v_other_voice uuid:=current_setting('hive.test_other_voice')::uuid;
 v_unscoped uuid:=current_setting('hive.test_unscoped')::uuid;
 v_allowed uuid:=current_setting('hive.test_allowed_cycle')::uuid;
 v_target uuid:=current_setting('hive.test_target_cycle')::uuid;
begin
 if (select count(*) from public.concept_access_161 where content_id=v_legacy)
     <>(select count(*) from public.communication_profiles where brand_id=v_brand and status='active')
  or not exists(select from public.concept_access_161 where content_id=v_legacy and profile_id=v_voice)
  or exists(select from public.concept_access_161 where content_id=v_legacy and (brand_id<>v_brand or profile_id=v_other_voice))
 then raise exception 'Acesso legado não respeita a marca';end if;
 if exists(select from public.concept_access_161 where content_id=v_unscoped)
 then raise exception 'Legado ambíguo exposto em mais de uma marca';end if;
 perform public.adopt_content_base(v_version,v_allowed);
 if not exists(select from public.content_base_uses where cycle_id=v_allowed and content_id=v_legacy and version_id=v_version)
 then raise exception 'Adoção legítima entre perfis da mesma marca recusada';end if;
 begin
   perform public.adopt_content_base(v_version,v_target);
   raise exception 'Adoção entre marcas foi permitida';
 exception when sqlstate 'PT409' then null;
 end;
 if exists(select from public.content_base_uses where cycle_id=v_target and content_id=v_legacy)
 then raise exception 'Tentativa recusada criou uso da base';end if;
end $$;
reset role;
rollback;
