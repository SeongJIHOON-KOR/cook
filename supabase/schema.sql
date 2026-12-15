-- 레시피 노트: Supabase SQL Editor에 그대로 붙여 넣고 Run 하세요. (여러 번 실행해도 안전)
-- 각 계정은 자기 레시피와 완료한 조리 기록만 읽고 쓸 수 있습니다.

create table if not exists public.recipes (
  owner_id   uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  version    integer     not null check (version > 0),
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);

create table if not exists public.cook_sessions (
  owner_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id           text        not null,
  recipe_id    text        not null,
  completed_at timestamptz not null,
  data         jsonb       not null,
  created_at   timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table public.recipes enable row level security;
alter table public.cook_sessions enable row level security;

drop policy if exists "recipes: owner read"   on public.recipes;
drop policy if exists "recipes: owner insert" on public.recipes;
drop policy if exists "recipes: owner update" on public.recipes;
drop policy if exists "recipes: owner delete" on public.recipes;
create policy "recipes: owner read"   on public.recipes for select to authenticated using ((select auth.uid()) = owner_id);
create policy "recipes: owner insert" on public.recipes for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "recipes: owner update" on public.recipes for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "recipes: owner delete" on public.recipes for delete to authenticated using ((select auth.uid()) = owner_id);

-- 완료한 조리 기록은 고치지 않습니다(같은 ID에 다른 내용이 오면 충돌로 알림).
drop policy if exists "sessions: owner read"   on public.cook_sessions;
drop policy if exists "sessions: owner insert" on public.cook_sessions;
create policy "sessions: owner read"   on public.cook_sessions for select to authenticated using ((select auth.uid()) = owner_id);
create policy "sessions: owner insert" on public.cook_sessions for insert to authenticated with check ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.recipes to authenticated;
grant select, insert on public.cook_sessions to authenticated;
