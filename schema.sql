-- ============================================================================
-- Calendario Compartido — Esquema SQL para Supabase (PostgreSQL + Realtime)
-- Copia y pega todo este script en el SQL Editor de tu proyecto de Supabase
-- y ejecútalo una vez. Es seguro volver a ejecutarlo (idempotente).
-- ============================================================================

-- 1. Extensión para hash seguro del PIN de pareja
create extension if not exists pgcrypto with schema extensions;

-- 2. Tabla de salas compartidas (una por pareja)
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(trim(code)) between 4 and 16),
  pin_hash text not null,
  name text not null default 'Nuestro Calendario',
  created_at timestamptz not null default now()
);

-- 3. Tabla de eventos del calendario
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  event_date date not null,
  start_time text check (start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text check (end_time is null or end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  is_all_day boolean not null default false,
  notes text,
  created_by text not null check (char_length(trim(created_by)) > 0),
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Índice para acelerar las consultas mensuales por sala y fecha
create index if not exists idx_events_room_date
  on public.events (room_id, event_date, start_time);

-- Trigger para actualizar updated_at automáticamente
create or replace function public.handle_events_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_events_updated_at on public.events;
create trigger trg_events_updated_at
  before update on public.events
  for each row
  execute function public.handle_events_updated_at();

-- 4. Configuración de Realtime (REPLICA IDENTITY FULL para recibir DELETE filtrados)
alter table public.events replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'events'
  ) then
    alter publication supabase_realtime add table public.events;
  end if;
end $$;

-- 5. Seguridad a nivel de fila (RLS)
alter table public.rooms enable row level security;
alter table public.events enable row level security;

-- Helper SECURITY DEFINER para validar existencia de sala sin exponer public.rooms
create or replace function public.room_exists(p_room_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (select 1 from public.rooms where id = p_room_id);
$$;

-- Políticas de public.rooms:
-- Sin acceso directo para anon/authenticated; el acceso se realiza únicamente
-- mediante las funciones RPC create_shared_room y join_shared_room con PIN.
drop policy if exists "No direct access to rooms" on public.rooms;

-- Políticas de public.events:
-- Solo se permiten operaciones sobre salas válidas (el room_id UUID solo se
-- obtiene al validar código + PIN a través del RPC).
drop policy if exists "Events select by valid room" on public.events;
create policy "Events select by valid room"
  on public.events
  for select
  to anon, authenticated
  using (public.room_exists(room_id));

drop policy if exists "Events insert into valid room" on public.events;
create policy "Events insert into valid room"
  on public.events
  for insert
  to anon, authenticated
  with check (public.room_exists(room_id));

drop policy if exists "Events update in valid room" on public.events;
create policy "Events update in valid room"
  on public.events
  for update
  to anon, authenticated
  using (public.room_exists(room_id))
  with check (public.room_exists(room_id));

drop policy if exists "Events delete in valid room" on public.events;
create policy "Events delete in valid room"
  on public.events
  for delete
  to anon, authenticated
  using (public.room_exists(room_id));

-- 6. Funciones RPC para crear y unirse a una sala con código + PIN
create or replace function public.create_shared_room(
  p_code text,
  p_pin text,
  p_name text default 'Nuestro Calendario'
)
returns table (
  id uuid,
  code text,
  name text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(regexp_replace(trim(p_code), '\s+', '', 'g'));
  v_pin text := trim(p_pin);
  v_name text := coalesce(nullif(trim(p_name), ''), 'Nuestro Calendario');
begin
  if char_length(v_code) < 4 or char_length(v_code) > 16 then
    raise exception 'El código de sala debe tener entre 4 y 16 caracteres.';
  end if;

  if v_pin !~ '^[0-9]{4,6}$' then
    raise exception 'El PIN debe tener entre 4 y 6 dígitos numéricos.';
  end if;

  if exists (select 1 from public.rooms r where r.code = v_code) then
    raise exception 'Ese código de sala ya existe. Elige otro o únete a ella.';
  end if;

  return query
  insert into public.rooms (code, pin_hash, name)
  values (v_code, crypt(v_pin, gen_salt('bf')), v_name)
  returning rooms.id, rooms.code, rooms.name;
end;
$$;

create or replace function public.join_shared_room(
  p_code text,
  p_pin text
)
returns table (
  id uuid,
  code text,
  name text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := upper(regexp_replace(trim(p_code), '\s+', '', 'g'));
  v_pin text := trim(p_pin);
begin
  return query
  select r.id, r.code, r.name
  from public.rooms r
  where r.code = v_code
    and r.pin_hash = crypt(v_pin, r.pin_hash);
end;
$$;

create or replace function public.update_room_name(
  p_room_id uuid,
  p_name text
)
returns table (
  id uuid,
  code text,
  name text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := coalesce(nullif(trim(p_name), ''), 'Nuestro Calendario');
begin
  return query
  update public.rooms r
  set name = v_name
  where r.id = p_room_id
  returning r.id, r.code, r.name;
end;
$$;

-- 7. Permisos de ejecución para los roles cliente de Supabase
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.events to anon, authenticated;
grant execute on function public.room_exists(uuid) to anon, authenticated;
grant execute on function public.create_shared_room(text, text, text) to anon, authenticated;
grant execute on function public.join_shared_room(text, text) to anon, authenticated;
grant execute on function public.update_room_name(uuid, text) to anon, authenticated;
