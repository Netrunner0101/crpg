-- CRPG engine: storage for Creator projects, published games and save files.
-- Apply with the Supabase CLI (`supabase db push`) or paste into the SQL editor.
--
-- Also enable: Authentication → Sign In / Providers → "Allow anonymous sign-ins".
-- The browser only ever uses the anon key; Row Level Security below decides
-- who can read and write each row.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------ shared
create or replace function public.crpg_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ------------------------------------------------------------------ projects (private: the Creator's editable projects)
create table if not exists public.projects (
  id         text primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text,
  ruleset    text,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_data_size check (pg_column_size(data) < 5 * 1024 * 1024)
);
create index if not exists projects_owner_updated on public.projects (owner, updated_at desc);

-- ------------------------------------------------------------------ games (published, playable modules; anyone with the id can play)
create table if not exists public.games (
  id         text primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text,
  ruleset    text,
  data       jsonb not null,
  public     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint games_data_size check (pg_column_size(data) < 5 * 1024 * 1024)
);
create index if not exists games_owner_updated on public.games (owner, updated_at desc);

-- ------------------------------------------------------------------ saves (private save files; id is chosen by the player per game/slot)
create table if not exists public.saves (
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  name       text,
  ruleset    text,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner, id),
  constraint saves_data_size check (pg_column_size(data) < 2 * 1024 * 1024)
);

-- ------------------------------------------------------------------ timestamps
drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects for each row execute function public.crpg_touch_updated_at();
drop trigger if exists games_touch on public.games;
create trigger games_touch before update on public.games for each row execute function public.crpg_touch_updated_at();
drop trigger if exists saves_touch on public.saves;
create trigger saves_touch before update on public.saves for each row execute function public.crpg_touch_updated_at();

-- ------------------------------------------------------------------ Row Level Security
alter table public.projects enable row level security;
alter table public.games    enable row level security;
alter table public.saves    enable row level security;

-- projects: only the owner
drop policy if exists "projects: owner reads"   on public.projects;
drop policy if exists "projects: owner inserts" on public.projects;
drop policy if exists "projects: owner updates" on public.projects;
drop policy if exists "projects: owner deletes" on public.projects;
create policy "projects: owner reads"   on public.projects for select to authenticated using (owner = (select auth.uid()));
create policy "projects: owner inserts" on public.projects for insert to authenticated with check (owner = (select auth.uid()));
create policy "projects: owner updates" on public.projects for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "projects: owner deletes" on public.projects for delete to authenticated using (owner = (select auth.uid()));

-- games: public ones are readable by everyone (share links); only the owner writes
drop policy if exists "games: read public or own" on public.games;
drop policy if exists "games: owner inserts"      on public.games;
drop policy if exists "games: owner updates"      on public.games;
drop policy if exists "games: owner deletes"      on public.games;
create policy "games: read public or own" on public.games for select to anon, authenticated using (public or owner = (select auth.uid()));
create policy "games: owner inserts"      on public.games for insert to authenticated with check (owner = (select auth.uid()));
create policy "games: owner updates"      on public.games for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "games: owner deletes"      on public.games for delete to authenticated using (owner = (select auth.uid()));

-- saves: only the owner
drop policy if exists "saves: owner reads"   on public.saves;
drop policy if exists "saves: owner inserts" on public.saves;
drop policy if exists "saves: owner updates" on public.saves;
drop policy if exists "saves: owner deletes" on public.saves;
create policy "saves: owner reads"   on public.saves for select to authenticated using (owner = (select auth.uid()));
create policy "saves: owner inserts" on public.saves for insert to authenticated with check (owner = (select auth.uid()));
create policy "saves: owner updates" on public.saves for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "saves: owner deletes" on public.saves for delete to authenticated using (owner = (select auth.uid()));

grant select, insert, update, delete on public.projects, public.games, public.saves to authenticated;
grant select on public.games to anon;
