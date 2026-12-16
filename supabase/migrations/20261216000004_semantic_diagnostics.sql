-- #151: comparação semântica em modo diagnóstico, sem novas chamadas de IA.
-- Não autoriza vínculos: não há registro de modelo nos vetores históricos.
begin;
create or replace function public.knowledge_base36_151(n bigint) returns text
language plpgsql immutable strict set search_path=pg_catalog,public as $$
declare out text:=''; digits text:='0123456789abcdefghijklmnopqrstuvwxyz';
begin
 if n<0 then raise exception 'Valor inválido'; end if;
 if n=0 then return '0'; end if;
 while n>0 loop
   out:=substr(digits,(n%36)::int+1,1)||out; n:=n/36;
 end loop;
 return out;
end $$;
-- Compatível com hashText de memory-text.ts: FNV-1a sobre unidades UTF-16.
create or replace function public.knowledge_hash_151(s text) returns text
language plpgsql immutable strict set search_path=pg_catalog,public as $$
declare h bigint:=2166136261; units bigint:=0; cp int; i int;
begin
 for i in 1..char_length(s) loop
   cp:=ascii(substr(s,i,1));
   if cp>65535 then
     h:=((h # (55296+((cp-65536)/1024))::bigint)*16777619)&4294967295;
     h:=((h # (56320+((cp-65536)%1024))::bigint)*16777619)&4294967295;
     units:=units+2;
   else
     h:=((h # cp::bigint)*16777619)&4294967295;
     units:=units+1;
   end if;
 end loop;
 return public.knowledge_base36_151(h)||public.knowledge_base36_151(units);
end $$;
create or replace function public.knowledge_trim_151(s text) returns text
language sql immutable strict set search_path=pg_catalog,public as $$
 select btrim(s,chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))
$$;
-- O resultado é exclusivamente diagnóstico; não é exposto ao cliente.
create or replace function public.inspect_knowledge_semantics_151(p_user uuid,p_brand uuid,p_limit integer default 180)
returns table(discovery_id uuid,candidate_id uuid,similarity double precision,margin double precision,base_count bigint,current_vectors bigint,signal text)
language sql stable security definer set search_path=pg_catalog,public as $$
 with bases as materialized (
   select c.id,c.mother_embedding as vec,
    coalesce(c.mother_embedding is not null and public.vector_norm(c.mother_embedding)>0 and c.mother_embedding_hash=
      public.knowledge_hash_151(public.knowledge_trim_151(public.knowledge_trim_151(coalesce(v.body->>'frase',''))||E'\n\n'||public.knowledge_trim_151(coalesce(v.body->>'texto','')))),false) as usable
   from public.contents c
   join public.communication_profiles p on p.id=c.profile_id and p.brand_id=p_brand and p.status='active'
   join lateral (select x.body from public.content_base_versions x where x.content_id=c.id and x.user_id=p_user and x.status='validated' order by x.ordinal desc limit 1) v on true
   where c.user_id=p_user and c.status='validated'
 ), coverage as (
   select count(*) as total,count(*) filter(where usable) as ready from bases
 ), loose as materialized (
   select k.id,ch.embedding
   from public.knowledge_discoveries k
   join public.knowledge_documents d on d.id=k.document_id and d.user_id=p_user and d.brand_id=p_brand and not d.archived
   join public.knowledge_chunks ch on ch.id=k.chunk_id and ch.document_id=d.id and ch.user_id=p_user
   where k.user_id=p_user and k.brand_id=p_brand and k.status='active' and k.content_id is null
    and ch.embedding is not null and public.vector_norm(ch.embedding)>0
    and not exists(select from public.knowledge_reviews r where r.discovery_id=k.id and r.blocked)
    and not exists(select from public.content_piece_plans pl where pl.discovery_ids @> array[k.id] and pl.status in ('planned','produced'))
    and not exists(select from public.knowledge_decisions kd where kd.user_id=p_user and kd.brand_id=p_brand and kd.state in ('dismissed','undone') and kd.ids @> array[k.id] and kd.decided_at>now()-interval '30 days')
   order by k.id limit greatest(0,least(coalesce(p_limit,180),180))
 ), distances as (
   select l.id,b.id as target,1-(l.embedding OPERATOR(public.<=>) b.vec) as sim
   from loose l cross join bases b where b.usable
 ), ranked as (
   select *,row_number() over(partition by id order by sim desc,target) as rn,
   lead(sim) over(partition by id order by sim desc,target) as second from distances
 )
 select l.id,r.target,r.sim,r.sim-r.second,c.total,c.ready,
   case when c.total=0 or r.target is null then 'no_comparison'
        when c.ready<>c.total then 'incomplete_coverage'
        when r.sim<0.82 then 'weak'
        when r.second is not null and r.sim-r.second<0.08 then 'ambiguous'
        else 'candidate_unverified_model' end
 from loose l cross join coverage c left join ranked r on r.id=l.id and r.rn=1
 order by l.id
$$;
revoke all on function public.knowledge_base36_151(bigint),public.knowledge_hash_151(text),public.knowledge_trim_151(text) from public,anon,authenticated,service_role;
revoke all on function public.inspect_knowledge_semantics_151(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.inspect_knowledge_semantics_151(uuid,uuid,integer) to service_role;
commit;
