-- Teste apenas em esquema descartável mínimo. Sem credenciais externas.
begin;
do $$
declare c campaigns; a uuid; b uuid; prior jsonb; result jsonb;
begin
 insert into social_accounts(platform,status) values('instagram','connected') returning id into a;
 insert into social_accounts(platform,status) values('linkedin','connected') returning id into b;
 insert into communication_profiles(version,status,is_default) values(1,'active',true);
 begin
   insert into campaigns(metadata,account_ids) values('{"cv":1,"networks":["instagram"]}',array[a,b]);
   raise exception 'aceitou canais diferentes';
 exception when others then if sqlerrm not like 'Escolha contas%' then raise; end if; end;
 insert into campaigns(metadata,account_ids) values('{"cv":1,"networks":["instagram"]}',array[a]) returning * into c;
 if (select count(*) from campaign_cycles)<>2 then raise exception 'ativação'; end if;
 perform cv01_action(c.id,'next',c.updated_at,2,10);
 perform cv01_action(c.id,'next',c.updated_at,2,10);
 if (select count(*) from campaign_cycles)<>3 then raise exception 'duplicata'; end if;
 begin
   update campaigns set status='ended' where id=c.id;
   raise exception 'encerrou automaticamente';
 exception when others then if sqlerrm not like 'Confirme%' then raise; end if; end;
 insert into user_posts(campaign_id,status,scheduled_date,account_id,metadata)
 select c.id,'scheduled',current_date+i,acc,jsonb_build_object('delivery_of',i) from generate_series(1,5)i cross join unnest(array[a,b])acc;
 select jsonb_agg(p order by id) into prior from user_posts p;
 result:=cv01_action(c.id,'summary',c.updated_at);
 if result->>'scheduled'<>'10' or (select status from campaigns where id=c.id)<>'active' then raise exception 'prévia'; end if;
 result:=cv01_action(c.id,'simple',c.updated_at);
 if result->>'mode'<>'simple' or result->>'snapshot' is not null then raise exception 'análise indevida'; end if;
 if (select jsonb_agg(p order by id) from user_posts p)<>prior then raise exception 'mudou agenda'; end if;
 insert into campaigns(metadata,status) values('{}','ended') returning * into c;
 result:=cv01_action(c.id,'review',c.updated_at);
 if result#>>'{snapshot,measured}' is distinct from '0' or (select status from campaigns where id=c.id)<>'ended' then raise exception 'legado'; end if;
end $$;
rollback;
