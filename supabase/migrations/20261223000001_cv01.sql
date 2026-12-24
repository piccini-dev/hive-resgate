-- CV-01. Somente novas campanhas marcadas recebem ciclos na ativação.
begin;
create or replace function public.cv01_guard() returns trigger language plpgsql
security invoker set search_path=public,pg_temp as $$
declare channel text; first_profile uuid;
begin
  if tg_op='UPDATE' then
    if old.metadata ? 'cv_close' and (new.status<>'ended' or new.metadata->'cv_close' is distinct from old.metadata->'cv_close') then
      raise exception 'Encerramento já registrado.';
    end if;
    if old.status<>'ended' and new.status='ended' and old.metadata->>'kind' is distinct from 'avulso'
      and (auth.uid() is distinct from old.user_id or coalesce(new.metadata#>>'{cv_close,mode}','') not in ('simple','review')) then
      raise exception 'Confirme o encerramento manual.';
    end if;
    if old.metadata->>'cv'='1' and (new.metadata->>'cv' is distinct from '1' or
      new.metadata->'networks' is distinct from old.metadata->'networks' or new.profile_id is distinct from old.profile_id) then
      raise exception 'O perfil e o canal são fixos nesta campanha.';
    end if;
  end if;
  if new.metadata->>'cv' is distinct from '1' then return new; end if;
  if tg_op='UPDATE' and old.account_ids=new.account_ids then return new; end if;
  channel:=new.metadata#>>'{networks,0}';
  if coalesce(channel,'') not in ('instagram','linkedin') or new.metadata->'networks'<>jsonb_build_array(channel)
    or cardinality(new.account_ids)=0 or exists (
      select 1 from unnest(new.account_ids) x where not exists (
        select 1 from social_accounts a where a.id=x and a.user_id=new.user_id and a.platform=channel and a.status='connected'
      )) then raise exception 'Escolha contas conectadas de um único canal.'; end if;
  if new.profile_id is null then
    select (array_agg(id))[1] into first_profile from communication_profiles
      where status='active' and is_default and public.is_brand_member(brand_id) having count(*)=1;
    new.profile_id:=first_profile;
  end if;
  select version into new.profile_version from communication_profiles
    where id=new.profile_id and status='active' and public.is_brand_member(brand_id);
  if not found then raise exception 'Escolha um perfil ativo para a campanha.'; end if;
  if new.start_date is null or new.duration_weeks is null or new.end_date is not null then
    raise exception 'Defina o primeiro período de planejamento sem data de encerramento.';
  end if;
  return new;
end $$;
drop trigger if exists cv01_guard on public.campaigns;
create trigger cv01_guard before insert or update on public.campaigns for each row execute function public.cv01_guard();

create or replace function public.cv01_initial() returns trigger language plpgsql
security invoker set search_path=public,pg_temp as $$
begin
  insert into campaign_cycles(campaign_id,user_id,idx,start_date,end_date,review_due)
    select new.id,new.user_id,i,new.start_date+7*(i-1),new.start_date+7*i-1,
      case when i=1 then (now() at time zone 'America/Sao_Paulo')::date else new.start_date+7*(i-1)-1 end
    from generate_series(1,new.duration_weeks) i;
  return new;
end $$;
drop trigger if exists cv01_initial on public.campaigns;
create trigger cv01_initial after insert on public.campaigns for each row when (new.metadata->>'cv'='1') execute function public.cv01_initial();

create or replace function public.cv01_action(p_id uuid,p_action text,p_revision timestamptz,p_last int default null,p_days int default 7)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare c campaigns; last_cycle campaign_cycles; stats jsonb; next_day date;
begin
  select * into strict c from campaigns where id=p_id and user_id=auth.uid() for update;
  if c.metadata->>'kind'='avulso' then raise exception 'Conteúdo avulso.'; end if;
  if p_action='next' then
    if c.status<>'active' or c.metadata->>'cv' is distinct from '1' or p_days is null or p_days not between 1 and 28 then raise exception 'Ciclo indisponível.'; end if;
    select * into strict last_cycle from campaign_cycles where campaign_id=c.id order by idx desc limit 1;
    if last_cycle.idx=p_last+1 then return to_jsonb(last_cycle); end if;
    if last_cycle.idx is distinct from p_last or c.updated_at is distinct from p_revision then raise exception 'Atualize a campanha antes de continuar.'; end if;
    next_day:=greatest(last_cycle.end_date+1,(now() at time zone 'America/Sao_Paulo')::date);
    insert into campaign_cycles(campaign_id,user_id,idx,start_date,end_date,review_due)
      values(c.id,c.user_id,last_cycle.idx+1,next_day,next_day+p_days-1,next_day-1) returning * into last_cycle;
    return to_jsonb(last_cycle);
  end if;
  if p_action is null or p_action not in ('preview','simple','review','summary') then raise exception 'Ação desconhecida.'; end if;
  if p_action='summary' and c.metadata ? 'cv_close' and c.metadata#>>'{cv_close,mode}' is distinct from 'review' then raise exception 'Revisão não solicitada.'; end if;
  select jsonb_build_object('scheduled',count(*) filter(where status='scheduled'),
    'published',count(*) filter(where status='published'),
    'originals',count(distinct coalesce(metadata->>'delivery_of',id::text)) filter(where status='published'))
    into stats from user_posts where user_id=c.user_id and campaign_id=c.id;
  if p_action in ('summary','review') then
    stats:=stats||jsonb_build_object('measured',(select count(*) from user_posts p where p.user_id=c.user_id
      and p.campaign_id=c.id and p.status='published' and exists(select 1 from post_metrics m
      where m.post_id=p.id and m.account_id=p.account_id and num_nonnulls(m.reach,m.impressions,m.likes,m.comments,m.shares,m.saves)>0)));
  end if;
  if p_action in ('summary','preview') then return stats; end if;
  if c.metadata ? 'cv_close' then return c.metadata->'cv_close'; end if;
  if c.updated_at is distinct from p_revision then raise exception 'Atualize a campanha antes de confirmar.'; end if;
  stats:=jsonb_build_object('mode',p_action,'at',now(),'by',auth.uid(),'before',c.status,
    'snapshot',case when p_action='review' then stats end);
  update campaigns set status='ended',metadata=metadata||jsonb_build_object('cv_close',stats) where id=c.id;
  if not found then raise exception 'Sem permissão para encerrar.'; end if;
  return stats;
end $$;
revoke all on function public.cv01_action(uuid,text,timestamptz,int,int) from public,anon;
grant execute on function public.cv01_action(uuid,text,timestamptz,int,int) to authenticated;
commit;
