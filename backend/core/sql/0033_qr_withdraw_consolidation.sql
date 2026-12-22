-- QR Withdraw consolidation: schema + RPCs only.
-- Apply ONLY to PartsFlow after a reviewed backup exists.
-- This script intentionally does not copy data or contain the Admin Key.
-- Existing QR codes remain valid because item.code and the public RPC names stay unchanged.
-- Fail closed if any target relation already exists: never reuse/revoke privileges on
-- an unrelated PartsFlow table with the same name.
do $preflight$
begin
  if to_regclass('public.items') is not null
     or to_regclass('public.withdrawals') is not null
     or to_regclass('private.settings') is not null
     or to_regprocedure('private.is_admin(text)') is not null
     or to_regprocedure('public.get_item(text)') is not null
     or to_regprocedure('public.withdraw(text,numeric,text,text)') is not null
     or to_regprocedure('public.admin_items(text)') is not null
     or to_regprocedure('public.admin_logs(text,integer)') is not null
     or to_regprocedure('public.admin_upsert_item(text,text,text,text)') is not null
     or to_regprocedure('public.admin_delete_item(text,text)') is not null then
    raise exception 'QR Withdraw migration stopped: one or more target tables or RPCs already exist; inspect and reconcile them before proceeding';
  end if;
end
$preflight$;

create schema if not exists private;

create table public.items (
  code text primary key,
  name text not null,
  spec text not null default '',
  updated_at timestamptz not null default now(),
  constraint items_code_check check (length(code) between 1 and 100),
  constraint items_name_check check (length(name) between 1 and 300),
  constraint items_spec_check check (length(spec) <= 2000)
);

create table public.withdrawals (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  code text not null,
  name text not null,
  spec text not null default '',
  qty numeric not null,
  requester text not null,
  process text not null,
  constraint withdrawals_qty_check check (qty > 0 and qty < 1000000),
  constraint withdrawals_requester_check check (length(requester) between 1 and 200),
  constraint withdrawals_process_check check (length(process) between 1 and 200)
);

create index withdrawals_created_at_idx
  on public.withdrawals (created_at desc);
create index withdrawals_code_idx
  on public.withdrawals (code);

create table private.settings (
  id integer primary key default 1,
  admin_key text not null,
  constraint settings_id_check check (id = 1)
);

alter table public.items enable row level security;
alter table public.withdrawals enable row level security;
alter table private.settings enable row level security;

-- No direct table access for browser clients. Revoke only the three tables created
-- by this migration; do not change schema-wide privileges used by other PartsFlow objects.
revoke all on table public.items, public.withdrawals, private.settings from public, anon, authenticated;

create or replace function private.is_admin(p_key text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from private.settings s where s.admin_key = p_key
  );
$function$;

create or replace function public.get_item(p_code text)
returns json
language sql
stable
security definer
set search_path to ''
as $function$
  select json_build_object('code', i.code, 'name', i.name, 'spec', i.spec)
  from public.items i
  where i.code = trim(p_code);
$function$;

create or replace function public.withdraw(
  p_code text, p_qty numeric, p_requester text, p_process text
)
returns json
language plpgsql
security definer
set search_path to ''
as $function$
declare
  it public.items;
  new_id bigint;
begin
  select * into it from public.items where code = trim(p_code);
  if not found then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'bad_qty';
  end if;
  if coalesce(trim(p_requester), '') = '' or coalesce(trim(p_process), '') = '' then
    raise exception 'missing_fields';
  end if;

  insert into public.withdrawals (code, name, spec, qty, requester, process)
  values (
    it.code, it.name, it.spec, p_qty,
    left(trim(p_requester), 200), left(trim(p_process), 200)
  )
  returning id into new_id;

  return json_build_object('ok', true, 'id', new_id);
end
$function$;

create or replace function public.admin_items(p_key text)
returns setof public.items
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_admin(p_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;
  return query select * from public.items order by code;
end
$function$;

create or replace function public.admin_logs(p_key text, p_limit integer default 2000)
returns setof public.withdrawals
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_admin(p_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;
  return query
    select * from public.withdrawals
    order by created_at desc
    limit least(greatest(coalesce(p_limit, 2000), 1), 20000);
end
$function$;

create or replace function public.admin_upsert_item(
  p_key text, p_code text, p_name text, p_spec text
)
returns json
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.is_admin(p_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;
  insert into public.items (code, name, spec, updated_at)
  values (trim(p_code), trim(p_name), coalesce(trim(p_spec), ''), now())
  on conflict (code) do update
    set name = excluded.name, spec = excluded.spec, updated_at = now();
  return json_build_object('ok', true);
end
$function$;

create or replace function public.admin_delete_item(p_key text, p_code text)
returns json
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.is_admin(p_key) then
    raise exception 'unauthorized' using errcode = '28000';
  end if;
  delete from public.items where code = p_code;
  return json_build_object('ok', true);
end
$function$;

-- Keep the same public behavior as the standalone QR site:
-- anonymous callers may scan/submit withdrawals; admin RPCs require p_key.
revoke all on function private.is_admin(text) from public, anon, authenticated;
revoke all on function public.get_item(text) from public;
revoke all on function public.withdraw(text, numeric, text, text) from public;
revoke all on function public.admin_items(text) from public;
revoke all on function public.admin_logs(text, integer) from public;
revoke all on function public.admin_upsert_item(text, text, text, text) from public;
revoke all on function public.admin_delete_item(text, text) from public;

grant execute on function public.get_item(text) to anon, authenticated, service_role;
grant execute on function public.withdraw(text, numeric, text, text) to anon, authenticated, service_role;
grant execute on function public.admin_items(text) to anon, authenticated, service_role;
grant execute on function public.admin_logs(text, integer) to anon, authenticated, service_role;
grant execute on function public.admin_upsert_item(text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.admin_delete_item(text, text) to anon, authenticated, service_role;
