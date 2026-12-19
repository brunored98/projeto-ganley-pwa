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
