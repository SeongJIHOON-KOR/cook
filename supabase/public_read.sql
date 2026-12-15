-- 레시피 공개 보기 + 관리자만 저장 (schema.sql 다음에 실행, 여러 번 실행해도 안전)
-- 1) 관리자 목록. 관리자 추가는 SQL로만 합니다:
--    insert into public.app_admins (user_id) select id from auth.users where email = '관리자 이메일';

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.app_admins enable row level security;  -- 정책 없음: 앱에서는 읽기·쓰기 불가

create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins where user_id = uid);
$$;
revoke all on function public.is_admin(uuid) from public;
grant execute on function public.is_admin(uuid) to anon, authenticated;

-- 2) 레시피: 관리자 소유 레시피는 누구나(로그인 없이) 읽기, 쓰기는 관리자 본인만
drop policy if exists "recipes: owner read"   on public.recipes;
drop policy if exists "recipes: public read"  on public.recipes;
drop policy if exists "recipes: owner insert" on public.recipes;
drop policy if exists "recipes: owner update" on public.recipes;
drop policy if exists "recipes: owner delete" on public.recipes;
create policy "recipes: public read" on public.recipes for select to anon, authenticated
  using (public.is_admin(owner_id) or (select auth.uid()) = owner_id);
create policy "recipes: owner insert" on public.recipes for insert to authenticated
  with check ((select auth.uid()) = owner_id and public.is_admin((select auth.uid())));
create policy "recipes: owner update" on public.recipes for update to authenticated
  using ((select auth.uid()) = owner_id and public.is_admin((select auth.uid())))
  with check ((select auth.uid()) = owner_id and public.is_admin((select auth.uid())));
create policy "recipes: owner delete" on public.recipes for delete to authenticated
  using ((select auth.uid()) = owner_id and public.is_admin((select auth.uid())));
grant select on public.recipes to anon;

-- 3) 조리 기록: 관리자 본인만 읽고 올리기(공개하지 않음)
drop policy if exists "sessions: owner insert" on public.cook_sessions;
create policy "sessions: owner insert" on public.cook_sessions for insert to authenticated
  with check ((select auth.uid()) = owner_id and public.is_admin((select auth.uid())));
