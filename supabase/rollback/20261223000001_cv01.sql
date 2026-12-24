-- Retirar o cliente novo antes. Manter campaign-tick sem fim automático.
begin;
drop trigger if exists cv01_initial on public.campaigns;
drop trigger if exists cv01_guard on public.campaigns;
drop function if exists public.cv01_initial();
drop function if exists public.cv01_guard();
drop function if exists public.cv01_action(uuid,text,timestamptz,int,int);
commit;
