-- 레시피 노트: 레시피는 누구나 읽기만, 등록·수정은 Supabase(대시보드·SQL)에서만.
-- 조리 기록은 각 기기 브라우저에만 저장하므로 서버 표가 없습니다.
-- 여러 번 실행해도 안전합니다. 예전 로그인용 표(비어 있음)는 지웁니다.

drop table if exists public.cook_sessions;
drop table if exists public.app_admins;
drop function if exists public.is_admin(uuid);

-- 예전 구조(owner_id 포함)라면 비어 있는 표이므로 새로 만듭니다.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'recipes' and column_name = 'owner_id'
  ) then
    drop table public.recipes;
  end if;
end $$;

create table if not exists public.recipes (
  id         text        primary key,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  constraint recipes_data_id_matches check (data->>'id' = id)
);

alter table public.recipes enable row level security;

drop policy if exists "recipes: public read" on public.recipes;
create policy "recipes: public read" on public.recipes for select to anon, authenticated using (true);
-- insert/update/delete 정책 없음 → 사이트(anon key)에서는 쓸 수 없고, 대시보드·SQL(관리 권한)에서만 씁니다.

revoke insert, update, delete on public.recipes from anon, authenticated;
grant select on public.recipes to anon, authenticated;

-- 레시피 등록·수정 예시
-- insert into public.recipes (id, data) values ('recipe-xxx', '{...레시피 JSON...}'::jsonb)
-- on conflict (id) do update set data = excluded.data, updated_at = now();
