-- Executar no SQL Editor do projeto Supabase.
create table if not exists public.ganley_records (
 user_id uuid not null references auth.users(id) on delete cascade,
 item_key text not null,
 data_value jsonb not null,
 changed_at_ms bigint not null,
 primary key (user_id, item_key),
 constraint ganley_key_length check(length(item_key) between 1 and 32),
 constraint ganley_time_valid check(changed_at_ms >= 0)
);
alter table public.ganley_records enable row level security;
revoke all on public.ganley_records from anon, authenticated;
grant select on public.ganley_records to authenticated;
-- Só leitura direta. Escrita passa pela função de fusão autorizada.
drop policy if exists "Ler apenas registos proprios" on public.ganley_records;
create policy "Ler apenas registos proprios" on public.ganley_records for select to authenticated using ((select auth.uid()) = user_id);
create or replace function public.ganley_merge(new_records jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare r jsonb; k text; val jsonb; ts bigint;
begin
 if (select auth.uid()) is null then raise exception 'Sessao necessaria'; end if;
 if jsonb_typeof(new_records) <> 'array' or jsonb_array_length(new_records) > 250 then raise exception 'Lote invalido'; end if;
 for r in select value from jsonb_array_elements(new_records) loop
  k:=r->>'item_key'; val:=r->'data_value'; ts:=(r->>'changed_at_ms')::bigint;
  if k is null or not (k='notes' or k ~ '^c:([0-9]|[1-9][0-9]{1,2}):([0-9]|1[0-9]|2[01])$')
    or (k like 'c:%' and split_part(k,':',2)::int >= 378)
    or ts is null or ts<0 or ts>floor(extract(epoch from clock_timestamp())*1000)::bigint+86400000
    or (k='notes' and (jsonb_typeof(val)<>'string' or length(val #>> '{}')>100000))
    or (k<>'notes' and jsonb_typeof(val)<>'boolean')
  then raise exception 'Registo invalido'; end if;
  insert into public.ganley_records (user_id,item_key,data_value,changed_at_ms)
  values ((select auth.uid()),k,val,ts)
  on conflict (user_id,item_key) do update set data_value=excluded.data_value,changed_at_ms=excluded.changed_at_ms
  where public.ganley_records.changed_at_ms < excluded.changed_at_ms;
 end loop;
end $$;
revoke all on function public.ganley_merge(jsonb) from public, anon;
grant execute on function public.ganley_merge(jsonb) to authenticated;
-- Reposição intencional dos dados da conta autenticada.
create or replace function public.ganley_clear()
returns void language plpgsql security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null then raise exception 'Sessao necessaria'; end if;
 delete from public.ganley_records where user_id=(select auth.uid());
end $$;
revoke all on function public.ganley_clear() from public, anon;
grant execute on function public.ganley_clear() to authenticated;

-- A long random code is a bearer credential. Store only its SHA-256 hash.
create extension if not exists pgcrypto with schema extensions;
create table if not exists public.ganley_sync_accounts (
 code_hash text primary key check(code_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now()
);
create table if not exists public.ganley_sync_records (
 code_hash text not null references public.ganley_sync_accounts(code_hash) on delete cascade,
 item_key text not null,
 data_value jsonb not null,
 changed_at_ms bigint not null check(changed_at_ms >= 0),
 primary key (code_hash, item_key),
 constraint ganley_sync_key_length check(length(item_key) between 1 and 32)
);
alter table public.ganley_sync_accounts enable row level security;
alter table public.ganley_sync_records enable row level security;
revoke all on public.ganley_sync_accounts, public.ganley_sync_records from public, anon, authenticated;

create or replace function public.ganley_sync_code_exists(p_sync_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_hash text;
begin
 if p_sync_code is null or p_sync_code !~ '^[A-Za-z0-9_-]{43}$' then return false; end if;
 v_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_sync_code,'UTF8'),'sha256'),'hex');
 return exists(select 1 from public.ganley_sync_accounts a where a.code_hash=v_hash);
end $$;
revoke all on function public.ganley_sync_code_exists(text) from public, anon, authenticated;
grant execute on function public.ganley_sync_code_exists(text) to anon, authenticated;

create or replace function public.ganley_sync_create(p_sync_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_hash text;
begin
 if p_sync_code is null or p_sync_code !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Codigo invalido'; end if;
 v_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_sync_code,'UTF8'),'sha256'),'hex');
 insert into public.ganley_sync_accounts(code_hash) values(v_hash) on conflict do nothing;
 return found;
end $$;
revoke all on function public.ganley_sync_create(text) from public, anon, authenticated;
grant execute on function public.ganley_sync_create(text) to anon, authenticated;

create or replace function public.ganley_sync_read(p_sync_code text, p_offset integer, p_limit integer)
returns table(item_key text,data_value jsonb,changed_at_ms bigint)
language plpgsql security definer set search_path = '' as $$
declare v_hash text;
begin
 if p_sync_code is null or p_sync_code !~ '^[A-Za-z0-9_-]{43}$'
    or p_offset is null or p_offset<0 or p_limit is null or p_limit<1 or p_limit>500
 then raise exception 'Pedido invalido'; end if;
 v_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_sync_code,'UTF8'),'sha256'),'hex');
 if not exists(select 1 from public.ganley_sync_accounts a where a.code_hash=v_hash) then raise exception 'Codigo nao encontrado'; end if;
 return query
  select r.item_key,r.data_value,r.changed_at_ms from public.ganley_sync_records r
  where r.code_hash=v_hash order by r.item_key offset p_offset limit p_limit;
end $$;
revoke all on function public.ganley_sync_read(text,integer,integer) from public, anon, authenticated;
grant execute on function public.ganley_sync_read(text,integer,integer) to anon, authenticated;

create or replace function public.ganley_sync_merge(p_sync_code text, p_records jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hash text; r jsonb; k text; val jsonb; ts bigint; ts_text text;
begin
 if p_sync_code is null or p_sync_code !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Codigo invalido'; end if;
 v_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_sync_code,'UTF8'),'sha256'),'hex');
 if not exists(select 1 from public.ganley_sync_accounts a where a.code_hash=v_hash) then raise exception 'Codigo nao encontrado'; end if;
 if p_records is null or jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records)>250 then raise exception 'Lote invalido'; end if;
 for r in select value from jsonb_array_elements(p_records) loop
  k:=r->>'item_key'; val:=r->'data_value'; ts_text:=r->>'changed_at_ms';
  if ts_text is null or ts_text !~ '^(0|[1-9][0-9]*)$' then raise exception 'Registo invalido'; end if;
  ts:=ts_text::bigint;
  if k is null or not (k='notes' or k ~ '^c:([0-9]|[1-9][0-9]{1,2}):([0-9]|1[0-9]|2[01])$')
    or (k like 'c:%' and split_part(k,':',2)::int >= 378)
    or ts>floor(extract(epoch from clock_timestamp())*1000)::bigint+86400000
    or (k='notes' and (jsonb_typeof(val) is distinct from 'string' or length(val #>> '{}')>100000))
    or (k<>'notes' and jsonb_typeof(val) is distinct from 'boolean')
  then raise exception 'Registo invalido'; end if;
  insert into public.ganley_sync_records(code_hash,item_key,data_value,changed_at_ms)
  values(v_hash,k,val,ts)
  on conflict(code_hash,item_key) do update set data_value=excluded.data_value,changed_at_ms=excluded.changed_at_ms
  where public.ganley_sync_records.changed_at_ms<excluded.changed_at_ms;
 end loop;
end $$;
revoke all on function public.ganley_sync_merge(text,jsonb) from public, anon, authenticated;
grant execute on function public.ganley_sync_merge(text,jsonb) to anon, authenticated;

create or replace function public.ganley_sync_clear(p_sync_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hash text;
begin
 if p_sync_code is null or p_sync_code !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Codigo invalido'; end if;
 v_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_sync_code,'UTF8'),'sha256'),'hex');
 if not exists(select 1 from public.ganley_sync_accounts a where a.code_hash=v_hash) then raise exception 'Codigo nao encontrado'; end if;
 delete from public.ganley_sync_records where code_hash=v_hash;
end $$;
revoke all on function public.ganley_sync_clear(text) from public, anon, authenticated;
grant execute on function public.ganley_sync_clear(text) to anon, authenticated;

create or replace function public.ganley_sync_revoke(p_sync_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hash text;
begin
 if p_sync_code is null or p_sync_code !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Codigo invalido'; end if;
 v_hash:=pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_sync_code,'UTF8'),'sha256'),'hex');
 delete from public.ganley_sync_accounts where code_hash=v_hash;
 if not found then raise exception 'Codigo nao encontrado'; end if;
end $$;
revoke all on function public.ganley_sync_revoke(text) from public, anon, authenticated;
grant execute on function public.ganley_sync_revoke(text) to anon, authenticated;

create table if not exists public.ganley_private_pages (
 user_id uuid primary key references auth.users(id) on delete cascade,
 html_content text not null check (octet_length(html_content) between 1 and 250000),
 progress_state jsonb not null default '{}'::jsonb
  check (jsonb_typeof(progress_state) = 'object' and octet_length(progress_state::text) <= 1000000),
 updated_at timestamptz not null default now()
);
alter table public.ganley_private_pages enable row level security;
revoke all on public.ganley_private_pages from public, anon, authenticated;
grant select, insert, update on public.ganley_private_pages to authenticated;
drop policy if exists "Aceder apenas a pagina privada propria" on public.ganley_private_pages;
create policy "Aceder apenas a pagina privada propria"
 on public.ganley_private_pages for all to authenticated
 using ((select auth.uid()) = user_id)
 with check ((select auth.uid()) = user_id);
